"""Offline setup-script safety checks. No Docker/network operations are performed."""
import contextlib
import importlib.util
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import MagicMock, patch

SCRIPT = Path(__file__).resolve().parents[1] / 'scripts' / 'setup-auth-staging.py'
spec = importlib.util.spec_from_file_location('auth_staging_setup', SCRIPT)
setup = importlib.util.module_from_spec(spec)
spec.loader.exec_module(setup)


class StagingSetupTests(unittest.TestCase):
    def test_explicit_flag_required_before_actions(self):
        with patch.object(setup.sys, 'argv', ['setup']), patch.object(setup, 'run') as run:
            with self.assertRaises(SystemExit):
                setup.main()
            run.assert_not_called()

    def test_never_overwrites_existing_directory(self):
        with tempfile.TemporaryDirectory() as folder, \
             patch.object(setup, 'ROOT', Path(folder)), \
             patch.object(setup.sys, 'platform', 'linux'), patch.object(setup.sys, 'argv', ['setup', '--create-isolated-staging']), \
             patch.object(setup.os, 'geteuid', return_value=1000), \
             patch.object(setup.shutil, 'which', return_value='/usr/bin/docker'), \
             patch.object(setup, 'run') as run:
            with self.assertRaises(SystemExit):
                setup.main()
            run.assert_not_called()

    def test_refuses_low_memory_before_creating_files_or_containers(self):
        original_read = Path.read_text
        def read(path, *args, **kwargs):
            if str(path) == '/proc/meminfo':
                return 'MemAvailable: 524288 kB\n'
            return original_read(path, *args, **kwargs)
        with tempfile.TemporaryDirectory() as folder, \
             patch.object(setup, 'ROOT', Path(folder) / 'staging'), \
             patch.object(setup.sys, 'platform', 'linux'), patch.object(setup.sys, 'argv', ['setup', '--create-isolated-staging']), \
             patch.object(setup.os, 'geteuid', return_value=1000), \
             patch.object(setup.shutil, 'which', return_value='/usr/bin/docker'), \
             patch.object(Path, 'read_text', read), \
             patch.object(setup, 'run') as run:
            with self.assertRaises(SystemExit):
                setup.main()
            run.assert_not_called()
            self.assertFalse(setup.ROOT.exists())

    def test_mac_refuses_nonlocal_docker_endpoint_before_writes(self):
        with tempfile.TemporaryDirectory() as folder, \
             patch.object(setup, 'ROOT', Path(folder) / 'staging'), \
             patch.object(setup.sys, 'platform', 'darwin'), \
             patch.object(setup.sys, 'argv', ['setup', '--create-isolated-mac-staging']), \
             patch.object(setup.os, 'geteuid', return_value=1000), \
             patch.dict(setup.os.environ, {'DOCKER_HOST': '', 'DOCKER_CONTEXT': ''}), \
             patch.object(setup.shutil, 'which', return_value='/usr/bin/docker'), \
             patch.object(setup.subprocess, 'check_output', return_value='ssh://other.example.test'), \
             patch.object(setup, 'run') as run:
            with self.assertRaisesRegex(SystemExit, 'local Docker Desktop Unix socket'):
                setup.main()
            run.assert_not_called()
            self.assertFalse(setup.ROOT.exists())

    def test_generated_stack_is_private_bounded_and_never_prints_keys(self):
        original_read = Path.read_text
        def read(path, *args, **kwargs):
            if str(path) == '/proc/meminfo':
                return 'MemAvailable: 1048576 kB\n'
            return original_read(path, *args, **kwargs)
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder) / 'staging'
            response = MagicMock()
            response.__enter__.return_value.status = 200
            response.__enter__.return_value.read.return_value = b'{"disable_signup":true}'
            output = io.StringIO()
            old_umask = setup.os.umask(0o077)
            try:
                with patch.object(setup, 'ROOT', root), \
                     patch.object(setup.sys, 'platform', 'linux'), patch.object(setup.sys, 'argv', ['setup', '--create-isolated-staging']), \
                     patch.object(setup.os, 'geteuid', return_value=1000), \
                     patch.object(setup.shutil, 'which', return_value='/usr/bin/docker'), \
                     patch.object(setup.shutil, 'disk_usage', return_value=MagicMock(free=10 * 1024 ** 3)), \
                     patch.object(Path, 'read_text', read), \
                     patch.object(setup.socket, 'socket'), \
                     patch.object(setup.subprocess, 'check_output', return_value=''), \
                     patch.object(setup.subprocess, 'run', return_value=MagicMock(returncode=1, stderr=b'No such resource')), \
                     patch.object(setup, 'run') as run, \
                     patch.object(setup.urllib.request, 'urlopen', return_value=response), \
                     contextlib.redirect_stdout(output):
                    setup.main()
            finally:
                setup.os.umask(old_umask)
            compose = (root / 'compose.yaml').read_text()
            self.assertIn('127.0.0.1:54331:8080', compose)
            self.assertIn('map_hash_bucket_size 1024;', (root / 'nginx.conf').read_text())
            self.assertIn('supabase/gotrue:v2.189.0', compose)
            self.assertEqual(compose.count('memswap_limit:'), 3)
            self.assertNotIn('/var/lib/docker', compose)
            self.assertNotIn('external:', compose)
            self.assertNotIn('restart: always', compose)
            self.assertEqual([call.args[-2:] for call in run.call_args_list if 'up' in call.args], [('up', '-d')])
            keys = json.loads((root / 'keys.json').read_text())
            for key in ('anonKey', 'adminKey'):
                self.assertNotIn(keys[key], output.getvalue())
            self.assertEqual((root / 'keys.json').stat().st_mode & 0o777, 0o600)
            self.assertEqual(root.stat().st_mode & 0o777, 0o700)


if __name__ == '__main__':
    unittest.main()
