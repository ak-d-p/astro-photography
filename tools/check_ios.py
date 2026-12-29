"""Static packaging checks after npm run sync. Xcode and device tests remain mandatory."""
from pathlib import Path
import plistlib
import json
import xml.etree.ElementTree as ET

root = Path("ios/App")
app = root / "App"
info = plistlib.loads((app / "Info.plist").read_bytes())
for key in ("NSCameraUsageDescription", "NSMotionUsageDescription", "NSLocationWhenInUseUsageDescription"):
    assert info[key].strip()
privacy = plistlib.loads((app / "PrivacyInfo.xcprivacy").read_bytes())
assert "C617.1" in privacy["NSPrivacyAccessedAPITypes"][0]["NSPrivacyAccessedAPITypeReasons"]
project = (root / "App.xcodeproj/project.pbxproj").read_text()
for name in ("PrivacyInfo.xcprivacy", "public", "Assets.xcassets"):
    assert project.count(f"{name} in Resources") == 2
for board in (app / "Base.lproj").glob("*.storyboard"):
    ET.parse(board)
for asset in (app / "Assets.xcassets").rglob("Contents.json"):
    for image in json.loads(asset.read_text()).get("images", []):
        assert (asset.parent / image["filename"]).is_file()
assert Path("dist/index.html").is_file()
for file in Path("dist").rglob("*"):
    if file.is_file():
        assert file.read_bytes() == (app / "public" / file.relative_to("dist")).read_bytes()
print("iOS bundle contents, declarations, storyboards and asset references passed static checks.")
