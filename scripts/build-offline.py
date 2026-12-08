"""Package the web app in one HTML file that can be opened without a server."""
from base64 import b64encode
from pathlib import Path

dist = Path(__file__).resolve().parents[1] / "dist"
markup = (dist / "index.html").read_text()
font = b64encode((dist / "fonts" / "GoogleSans.woff").read_bytes()).decode("ascii")
license_text = (dist / "fonts" / "OFL.txt").read_text()
css = (dist / "style.css").read_text().replace("fonts/GoogleSans.woff", "data:font/woff;base64," + font)
markup = markup.replace('<link rel="stylesheet" href="style.css">', '<!--\n' + license_text + '\n-->\n<style>\n' + css + '\n</style>')
for file in ("blueprints.js", "authored-questions.js", "exam-pdf.js", "app.js"):
    markup = markup.replace(f'<script defer src="{file}"></script>', "")
    script = (dist / file).read_text().replace("</script", "<\\/script")
    markup = markup.replace("</body>", "<script>\n" + script + "\n</script>\n</body>")
(dist / "exam-blueprint-offline.html").write_text(markup)
