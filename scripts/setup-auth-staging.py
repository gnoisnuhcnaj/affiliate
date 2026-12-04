#!/usr/bin/env python3
"""One-shot isolated staging setup. Never run against production volumes.
Run with python3 -I. This creates no Auth users and sends no mail.
"""
import base64
import hashlib
import hmac
import json
import os
from pathlib import Path
import secrets
import shlex
import shutil
import socket
import subprocess
import sys
import time
import urllib.request

PROJECT = 'affiliate-auth-staging'
PORT = 54331
ROOT = Path.home() / PROJECT


def run(*args):
    subprocess.run(args, check=True)


def encode(value):
    return base64.urlsafe_b64encode(value).rstrip(b'=').decode()


def jwt(secret, role):
    now = int(time.time())
    header = encode(json.dumps({'alg': 'HS256', 'typ': 'JWT'}, separators=(',', ':')).encode())
    payload = encode(json.dumps({'iss': 'auth-staging', 'role': role, 'iat': now, 'exp': now + 86400 * 7}, separators=(',', ':')).encode())
    data = header + '.' + payload
    return data + '.' + encode(hmac.new(secret.encode(), data.encode(), hashlib.sha256).digest())


def main():
    local_mac = sys.argv[1:] == ['--create-isolated-mac-staging']
    if not local_mac and sys.argv[1:] != ['--create-isolated-staging']:
        raise SystemExit('Explicit flag required: --create-isolated-staging or --create-isolated-mac-staging')
    if sys.platform != ('darwin' if local_mac else 'linux'):
        raise SystemExit('Staging flag does not match this operating system')
    if os.geteuid() == 0:
        raise SystemExit('Run as the normal user, not sudo/root')
    if not shutil.which('docker'):
        raise SystemExit('Docker not found; nothing installed')
    if ROOT.exists():
        raise SystemExit('Staging directory already exists; refusing overwrite/retry. Inspect existing state first.')
    docker = ['docker']
    if local_mac:
        if os.environ.get('DOCKER_HOST') or os.environ.get('DOCKER_CONTEXT'):
            raise SystemExit('Unset Docker endpoint overrides before creating local staging')
        endpoint = subprocess.check_output(['docker', 'context', 'inspect', 'desktop-linux', '--format', '{{.Endpoints.docker.Host}}'], text=True).strip()
        if endpoint != f'unix://{Path.home() / ".docker/run/docker.sock"}':
            raise SystemExit('Mac staging requires the local Docker Desktop Unix socket')
        docker += ['--context', 'desktop-linux']
        memory = int(subprocess.check_output([*docker, 'info', '--format', '{{.MemTotal}}'], text=True))
        if memory < 2 * 1024 ** 3:
            raise SystemExit('Docker Desktop needs at least 2GiB assigned RAM')
    else:
        available = next(int(line.split()[1]) for line in Path('/proc/meminfo').read_text().splitlines() if line.startswith('MemAvailable:'))
        if available < 768 * 1024:
            raise SystemExit('Insufficient headroom: require at least 768MiB available RAM')
    if shutil.disk_usage(Path.home()).free < 5 * 1024 ** 3:
        raise SystemExit('Insufficient headroom: require at least 5GiB disk')
    run(*docker, 'compose', 'version')
    for kind in ('container', 'network', 'volume'):
        command = [*docker, kind, 'ls'] + (['--all'] if kind == 'container' else [])
        result = subprocess.check_output(command + ['--filter', 'label=com.docker.compose.project=' + PROJECT, '--format', '{{.ID}}' if kind != 'volume' else '{{.Name}}'], text=True)
        if result.strip():
            raise SystemExit('Staging resources already exist; refusing to adopt them')
    # A pre-existing unlabelled volume/network could otherwise be adopted by
    # Compose even though the project-label check above found no resources.
    for kind, name in [('volume', PROJECT + '_pgdata'), ('network', PROJECT + '_default')]:
        probe = subprocess.run([*docker, kind, 'inspect', name], stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        if probe.returncode == 0:
            raise SystemExit('Conflicting staging resource name exists; refusing adoption')
        if b'no such' not in probe.stderr.lower() and b'not found' not in probe.stderr.lower():
            raise SystemExit('Unable to verify staging resource isolation; no startup attempted')
    with socket.socket() as probe:
        probe.bind(('127.0.0.1', PORT))
    os.umask(0o077)
    ROOT.mkdir(mode=0o700)
    secret = secrets.token_hex(32)
    db_password = secrets.token_hex(32)
    auth_password = secrets.token_hex(32)
    anon = jwt(secret, 'anon')
    admin = jwt(secret, 'service_role')
    origin = 'http://localhost:' + str(PORT)
    env = '\n'.join([
        'STAGING_POSTGRES_PASSWORD=' + db_password,
        'STAGING_AUTH_PASSWORD=' + auth_password,
        'STAGING_JWT_SECRET=' + secret,
    ]) + '\n'
    (ROOT / '.env').write_text(env)
    (ROOT / 'keys.json').write_text(json.dumps({'origin': origin, 'anonKey': anon, 'adminKey': admin}, indent=2) + '\n')
    (ROOT / 'init.sql').write_text("CREATE ROLE supabase_auth_admin LOGIN NOINHERIT PASSWORD '" + auth_password + "';\nCREATE SCHEMA auth AUTHORIZATION supabase_auth_admin;\nGRANT CREATE ON DATABASE postgres TO supabase_auth_admin;\nALTER ROLE supabase_auth_admin SET search_path TO auth;\n")
    # Entry-point switches to postgres before reading init SQL. The containing
    # host directory stays0700; only this bind-mounted file needs container read.
    (ROOT / 'init.sql').chmod(0o644)
    auth_database_url = 'postgres://supabase_auth_admin:' + auth_password + '@postgres:5432/postgres'
    (ROOT / 'auth.env').write_text('\n'.join([
        'GOTRUE_API_HOST=0.0.0.0', 'GOTRUE_API_PORT=9999', 'PORT=9999',
        'API_EXTERNAL_URL=' + origin, 'GOTRUE_SITE_URL=http://localhost:3010',
        'GOTRUE_DB_DRIVER=postgres', 'GOTRUE_DB_DATABASE_URL=' + auth_database_url,
        'DB_NAMESPACE=auth', 'GOTRUE_JWT_SECRET=' + secret, 'GOTRUE_JWT_ISSUER=' + origin + '/auth/v1',
        'GOTRUE_JWT_AUD=authenticated', 'GOTRUE_JWT_ADMIN_ROLES=service_role', 'GOTRUE_JWT_EXP=3600',
        'GOTRUE_DISABLE_SIGNUP=true', 'GOTRUE_EXTERNAL_EMAIL_ENABLED=true', 'GOTRUE_MAILER_AUTOCONFIRM=false',
        'GOTRUE_MFA_TOTP_ENROLL_ENABLED=true', 'GOTRUE_MFA_TOTP_VERIFY_ENABLED=true',
    ]) + '\n')
    (ROOT / 'nginx.conf').write_text('''events { worker_connections 64; }
http {
  access_log off;
  # The generated JWT keys are too long for nginx's default map bucket.
  map_hash_bucket_size 1024;
  map $http_apikey $allowed { default 0; "''' + anon + '''" 1; "''' + admin + '''" 1; }
  server {
    listen 8080;
    client_max_body_size 16k;
    client_body_timeout 10s;
    location /auth/v1/ {
      if ($allowed = 0) { return 401; }
      proxy_pass http://auth:9999/;
      proxy_read_timeout 15s;
      proxy_connect_timeout 3s;
      proxy_set_header Host $host;
      proxy_set_header Authorization $http_authorization;
    }
    location / { return 404; }
  }
}
''')
    # All names/volumes/networks scoped to a new Compose project. No prod mounts.
    (ROOT / 'compose.yaml').write_text('''name: affiliate-auth-staging
services:
  postgres:
    image: postgres:16-alpine
    mem_limit: 256m
    memswap_limit: 256m
    cpus: 0.35
    pids_limit: 96
    restart: "no"
    environment:
      POSTGRES_PASSWORD: ${STAGING_POSTGRES_PASSWORD}
    command: ["postgres", "-c", "shared_buffers=32MB", "-c", "max_connections=20", "-c", "work_mem=1MB"]
    volumes:
      - pgdata:/var/lib/postgresql/data
      - ./init.sql:/docker-entrypoint-initdb.d/01-auth.sql:ro
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U postgres -d postgres"]
      interval: 5s
      timeout: 3s
      retries: 20
    logging: {driver: json-file, options: {max-size: 5m, max-file: "2"}}
  auth:
    image: supabase/gotrue:v2.189.0
    mem_limit: 224m
    memswap_limit: 224m
    cpus: 0.35
    pids_limit: 96
    restart: "no"
    env_file: auth.env
    depends_on:
      postgres: {condition: service_healthy}
    logging: {driver: json-file, options: {max-size: 5m, max-file: "2"}}
  gateway:
    image: nginx:1.28.0-alpine
    mem_limit: 32m
    memswap_limit: 32m
    cpus: 0.05
    pids_limit: 32
    restart: "no"
    ports: ["127.0.0.1:54331:8080"]
    volumes: ["./nginx.conf:/etc/nginx/nginx.conf:ro"]
    depends_on: [auth]
    logging: {driver: json-file, options: {max-size: 5m, max-file: "2"}}
volumes:
  pgdata:
''')
    compose = [*docker, 'compose', '--project-name', PROJECT, '--project-directory', str(ROOT), '--env-file', str(ROOT / '.env'), '-f', str(ROOT / 'compose.yaml')]
    run(*compose, 'config', '--quiet')
    run(*compose, 'up', '-d')
    run(*compose, 'ps')
    # Gateway request verifies private routing + disabled signup; never prints key.
    request = urllib.request.Request('http://127.0.0.1:' + str(PORT) + '/auth/v1/settings', headers={'apikey': anon})
    try:
        with urllib.request.urlopen(request, timeout=15) as response:
            data = json.loads(response.read(65536))
            print('STAGING SETTINGS HTTP:', response.status, 'disable_signup:', data.get('disable_signup'))
    except Exception:
        print('Staging health not confirmed yet. Do not rerun setup or inspect env/secrets in chat.')
    print('Resource limit: total512MiB, CPU0.75, no extra swap. Observe host pressure before tests.')
    print('No users created; no mail sent; no production resources configured.')
    print('Stop staging only (preserves volume): ' + shlex.join([*compose, 'stop']))
    print('Private keys stored locally in staging directory. DO NOT paste .env, auth.env, keys.json, init.sql or nginx.conf into chat.')


if __name__ == '__main__':
    main()
