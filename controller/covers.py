"""Song covers, for the phone's notification: the picture inside the song's file, or else
Telegram's thumbnail of it. Small JPEGs, kept in memory for the last few songs only."""
import asyncio

KEEP = 16
BIGGEST = 300_000                      # bytes
COVERS = {}                            # song id -> JPEG, oldest first


def remember(song, jpeg):
    COVERS.pop(song, None)
    COVERS[song] = jpeg
    while len(COVERS) > KEEP:
        COVERS.pop(next(iter(COVERS)))


async def from_file(path):
    """The first picture in a file as a square JPEG of at most 512 px, or None."""
    proc = await asyncio.create_subprocess_exec(
        "nice", "-n", "15", "ffmpeg", "-nostdin", "-v", "error", "-threads", "1", "-i", str(path), "-an", "-map", "0:v:0",
        "-frames:v", "1", "-vf", "crop='min(iw,ih)':'min(iw,ih)',scale='min(512,iw)':-1", "-pix_fmt", "yuvj420p", "-q:v", "4",
        "-f", "image2pipe", "-c:v", "mjpeg", "pipe:1", stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL)
    try:
        out, _ = await asyncio.wait_for(proc.communicate(), 10)
    finally:
        if proc.returncode is None:
            proc.kill()
            await proc.wait()
    return out if proc.returncode == 0 and out[:2] == b"\xff\xd8" and len(out) <= BIGGEST else None


async def get(song, files, thumbnail=None):
    """Finds a song's cover in these files, or through thumbnail() (its bytes or None). Having
    none, or any trouble, is fine: the player draws its own."""
    if song in COVERS:
        return
    try:
        for f in dict.fromkeys(files):
            jpeg = await from_file(f)
            if jpeg:
                return remember(song, jpeg)
        jpeg = await asyncio.wait_for(thumbnail(), 10) if thumbnail else None
        if jpeg and jpeg[:2] == b"\xff\xd8" and len(jpeg) <= BIGGEST:
            remember(song, jpeg)
    except Exception as e:
        print(f"Cover of {song}: {type(e).__name__}: {e}")
