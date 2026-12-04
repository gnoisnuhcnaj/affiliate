import { mkdtemp, mkdir, writeFile, symlink, rm, realpath } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, it } from 'vitest'
import { createNativeFileVerifier } from '@/connector/core/native-file-verifier'
import { nativeFileIdentity } from '@/connector/protocol/native-resources'

it('verifies owned input and new output without creating files and rejects outside/symlink parents', async () => {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'native-file-policy-')))
  try {
    const privateRoot = path.join(root, 'private'), other = path.join(root, 'other')
    await mkdir(privateRoot); await mkdir(other)
    await writeFile(path.join(privateRoot,'input.apk'),'synthetic')
    await writeFile(path.join(other,'secret.apk'),'private')
    await symlink(other,path.join(privateRoot,'linked'),'dir')
    const verify = createNativeFileVerifier({cwd:privateRoot,privateRoots:[privateRoot]})
    const identity=(p:string)=>nativeFileIdentity(p,privateRoot,process.platform==='win32'?'win32':'posix')
    await verify({mode:'read',path:'input.apk'},identity('input.apk'))
    await verify({mode:'write',path:'new.png'},identity('new.png'))
    await expect(verify({mode:'read',path:'../other/secret.apk'},identity('../other/secret.apk'))).rejects.toThrow(/outside/)
    await expect(verify({mode:'read',path:'linked/secret.apk'},identity('linked/secret.apk'))).rejects.toThrow(/symlink|reparse/)
    await expect(verify({mode:'read',path:'input.apk'},identity('other.apk'))).rejects.toThrow(/identity/)
    await expect(verify({mode:'read',path:'new.png'},identity('new.png'))).rejects.toThrow(/unavailable/)
  } finally { await rm(root,{recursive:true,force:true}) }
})
