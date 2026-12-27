import hashlib, json, os, re, subprocess, tempfile, urllib.request
from pathlib import Path
from PIL import Image

endpoint = "https://newsceneagb.pages.dev/api/nameplates"

def call(query="", data=b""):
    auth = urllib.request.Request(os.environ["ACTIONS_ID_TOKEN_REQUEST_URL"] + "&audience=sceneagb-plates",
        headers={"Authorization": "Bearer " + os.environ["ACTIONS_ID_TOKEN_REQUEST_TOKEN"]})
    with urllib.request.urlopen(auth, timeout=15) as response:
        token = json.load(response)["value"]
    # Keep credentials out of command lines and error output.
    request = urllib.request.Request(endpoint + query, data=data, headers={"Authorization": "Bearer " + token,
        "User-Agent":"SceneAGB-Nameplates/1.0", "Content-Type":"application/octet-stream"})
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            return response.read()
    except urllib.error.HTTPError as err:
        import base64
        claims = json.loads(base64.urlsafe_b64decode(token.split(".")[1]+"=="))
        print("Workflow", claims.get("workflow_ref"), "audience matches", claims.get("aud")=="sceneagb-plates")
        print("Response status", err.code, "body size", len(err.read()))
        raise

def convert(src, dest):
    codec = subprocess.check_output(["ffprobe", "-v","error","-select_streams","v:0","-show_entries",
        "stream=codec_name","-of","csv=p=0",str(src)],timeout=10).strip()
    decoder = {b"vp9":"libvpx-vp9", b"vp8":"libvpx"}[codec]
    for height, fps, quality in [(96, 24, 85), (72, 18, 75), (60, 15, 65)]:
        subprocess.run(["ffmpeg","-v","error","-y","-c:v",decoder,"-i",str(src),"-an","-t","30",
            "-vf",f"fps={fps},scale=-2:{height}:flags=lanczos,format=yuva420p",
            "-c:v","libwebp_anim","-quality",str(quality),"-loop","0",str(dest)],check=True,timeout=60)
        if dest.stat().st_size <= 1000000:
            with Image.open(dest) as im:
                if not im.is_animated or im.info.get("loop") != 0:
                    raise ValueError("Animation missing")
                for frame in range(im.n_frames):
                    im.seek(frame)
                    if im.convert("RGBA").getchannel("A").getextrema()[0] < 20:
                        return dest.read_bytes()
            raise ValueError("Transparency missing")
    raise ValueError("Animation too large")

def convert_row(row):
    asset = row["asset"]
    if not re.fullmatch(r"nameplates/(?:[\w-]+/)+", asset) or hashlib.sha256(asset.encode()).hexdigest() != row["id"]:
        raise ValueError("Invalid asset")
    with tempfile.TemporaryDirectory() as directory:
        src = Path(directory)/"source.webm"
        source = urllib.request.Request("https://cdn.discordapp.com/assets/collectibles/"+asset+"asset.webm",headers={"User-Agent":"SceneAGB-Nameplates/1.0"})
        with urllib.request.urlopen(source, timeout=30) as response:
            data = response.read(16000001)
            if len(data)>16000000:
                raise ValueError("Source too large")
            src.write_bytes(data)
        output = convert(src, Path(directory)/"plate.webp")
        call("?id="+row["id"],output)
        print("Verified and saved animation:",len(output),"bytes")

def main():
    failed = 0
    for row in json.loads(call()):
        try:
            convert_row(row)
        except Exception as error:
            print("Conversion failed:", type(error).__name__)
            failed += 1
    if failed:
        raise RuntimeError(f"{failed} conversion(s) failed")

if __name__ == "__main__":
    main()
