"""Static assistant-image delivery; scoped target paths are assigned by the server."""
import io
import os
import tempfile
from pathlib import Path
from PIL import Image
from concept_images import ImageJobs

LAYOUTS = {"square": ("1024x1024", "1:1"), "landscape": ("1536x1024", "3:2"), "portrait": ("1024x1536", "2:3")}

def generate_assistant_image(payload, config, request=None):
    prompt = payload.get("description", "")
    if not isinstance(prompt, str) or not prompt.strip() or len(prompt) > 6000:
        raise ValueError("图片描述为空或过长")
    if payload.get("layout") not in LAYOUTS:
        raise ValueError("图片构图无效")
    refs = payload.get("references", [])
    if not isinstance(refs, list) or len(refs) > 11 or any(not isinstance(v, str) or not v.startswith(("data:image/png;base64,", "data:image/jpeg;base64,")) for v in refs):
        raise ValueError("参考图片格式无效")
    if not config.get("IMAGE_API_KEY"):
        raise ValueError("图片服务暂不可用，请联系管理员")
    jobs = ImageJobs(root=Path(payload["target"]).parent, config=config)
    size, aspect = LAYOUTS[payload["layout"]]
    # No industrial-rendering template, no automatic retries and no remote URLs in delivery metadata.
    raw, _ = (request or jobs._request_image)(prompt, references=refs, size=size, aspect_ratio=aspect)
    target = Path(payload["target"])
    with Image.open(io.BytesIO(raw)) as image:
        if image.format not in ("PNG", "JPEG", "WEBP") or min(image.size) < 256 or max(image.size) > 8192 or image.width * image.height > 20_000_000:
            raise ValueError("返回图片格式或尺寸无效")
        image.load()
        if image.mode not in ("RGB", "RGBA"):
            image = image.convert("RGBA" if "transparency" in image.info else "RGB")
        buffer = io.BytesIO()
        image.save(buffer, "PNG")
        data = buffer.getvalue()
        if len(data) > 20 * 1024 * 1024:
            raise ValueError("生成图片过大，未交付")
        target.parent.mkdir(parents=True, exist_ok=True)
        fd, temp = tempfile.mkstemp(prefix=".assistant-image-", dir=target.parent)
        try:
            with os.fdopen(fd, "wb") as out:
                out.write(data)
            os.chmod(temp, 0o600)
            os.replace(temp, target)
        finally:
            Path(temp).unlink(missing_ok=True)
        return {"width": image.width, "height": image.height}
