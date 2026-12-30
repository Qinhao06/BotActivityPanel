import { constants } from 'node:fs'
import { open, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

// One file per request, comfortably below the 1 MiB JSON response limit.
// Only worker-side worktree metadata can supply the path. No directory scan.
export async function readAvatar(home?: string, root = join(homedir(),'.orca','bots')) {
  if (!home || resolve(home) !== home || dirname(home) !== root) return ''
  try {
    if (await realpath(home) !== home) return ''
    const path = join(home,'avatar.png')
    if (await realpath(path) !== path) return ''
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    try {
      const stat = await file.stat()
      if (!stat.isFile() || stat.nlink !== 1 || stat.size < 45 || stat.size > 720 * 1024) return ''
      const png = Buffer.alloc(stat.size)
      if ((await file.read(png)).bytesRead !== png.length ||
          png.toString('hex',0,16) !== '89504e470d0a1a0a0000000d49484452' ||
          png.toString('hex',png.length-12) !== '0000000049454e44ae426082') return ''
      const side = png.readUInt32BE(16)
      if (!side || side > 2048 || side !== png.readUInt32BE(20)) return ''
      return png.toString('base64')
    } finally { await file.close() }
  } catch { return '' }
}
