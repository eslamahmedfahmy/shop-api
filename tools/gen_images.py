# Generates placeholder PNGs into public/images (run once; output is committed).
import sqlite3, os
from PIL import Image, ImageDraw, ImageFont
os.environ.setdefault('DB_PATH', ':memory:')
prods = [("Wireless Headphones","#4263eb"),("Smart Watch","#f76707"),("Laptop Stand","#37b24d"),("Cotton T-Shirt","#ae3ec9"),("Denim Jacket","#1098ad"),("Yoga Mat","#e03131"),("Running Shoes","#4263eb"),("Desk Lamp","#f76707"),("Floor Lamp","#37b24d"),("Clean Code","#ae3ec9"),("Dart in Action","#1098ad"),("Power Bank 20000mAh","#e03131")]
banners = [("Big sale","#0d6efd"),("New arrivals","#e8590c"),("Free shipping","#2f9e44")]
cats = ["Electronics","Clothes","Sports","Lighting","Books"]
try: font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 34)
except Exception: font = ImageFont.load_default()
def make(path, text, color, size):
    im = Image.new("RGB", size, color); d = ImageDraw.Draw(im)
    words = text.split(); lines=[]; cur=""
    for w in words:
        t=(cur+" "+w).strip()
        if d.textlength(t,font=font) > size[0]-40 and cur: lines.append(cur); cur=w
        else: cur=t
    lines.append(cur); h=44*len(lines); y=(size[1]-h)//2
    for l in lines:
        d.text(((size[0]-d.textlength(l,font=font))/2,y),l,fill="white",font=font); y+=44
    im.save(path)
for i,(n,c) in enumerate(prods,1): make(f"public/images/product-{i}.png", n, c, (400,400))
for i,(n,c) in enumerate(banners,1): make(f"public/images/banner-{i}.png", n, c, (800,350))
for i,n in enumerate(cats,1): make(f"public/images/category-{i}.png", n, "#495057", (300,300))
