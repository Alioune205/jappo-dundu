"""
Découpe le symbole Jappo Dundu en pièces pour l'animation d'entrée de
l'application mobile (mobile/src/features/entrance) : goutte, personne de
gauche, personne de droite, main, pouls. Superposées, elles redonnent
exactement logo-mark.png.

Usage : python branding/generate_splash_layers.py   (depuis la racine du dépôt)
Affiche la position de chaque pièce, à recopier dans pieces.ts.
"""
import os

import cv2
import numpy as np
from PIL import Image

SIDE = 720  # symbole affiché jusqu'à 220 points, écrans ×3
OUT = os.path.join('mobile', 'assets', 'entrance')
LIGHT_NAVY = (241, 245, 249)  # même clair que logo-mark-dark.png

rgb = np.asarray(Image.open('branding/logo-source.png').convert('RGB')).astype(np.float64)
alpha = np.clip((255.0 - rgb.min(axis=2) - 8.0) / 160.0, 0, 1)
safe = np.where(alpha > 0, alpha, 1)
color = np.clip((rgb - 255.0 * (1 - alpha[..., None])) / safe[..., None], 0, 255)
rgba = np.dstack([color, alpha * 255]).astype(np.uint8)
# Aplats unis (moyenne du rouge et du marine) : le grain de l'image source triplait le poids.
solid = alpha > 0.95
r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
RED = rgb[solid & (r > 150) & (g < 90)].mean(axis=0).round()
NAVY = rgb[solid & (b > r + 30) & (r < 60)].mean(axis=0).round()

# Même cadrage que generate_logo_assets.py : symbole seul, marge de 2 %.
ys, xs = np.nonzero(rgba[100:780, :, 3] > 10)
mark = rgba[ys.min() + 100:ys.max() + 101, xs.min():xs.max() + 1]
h, w = mark.shape[:2]
side = int(max(w, h) * 1.04)
square = np.zeros((side, side, 4), np.uint8)
top, left = (side - h) // 2, (side - w) // 2
square[top:top + h, left:left + w] = mark

# Pièces : taches reliées, chaque pixel de bord rattaché à la plus proche.
count, labels, stats, centers = cv2.connectedComponentsWithStats((square[..., 3] > 128).astype(np.uint8), connectivity=4)
pieces = {name: np.zeros((side, side), np.uint8) for name in ('drop', 'left', 'right', 'hand', 'pulse')}
for k in range(1, count):
    if stats[k, cv2.CC_STAT_AREA] < 60:
        continue
    x, y, bw, bh = stats[k, :4] / side
    cx = x + bw / 2
    if y + bh < 0.36 and 0.35 < cx < 0.65:
        name = 'drop'
    elif 0.2 < x and x + bw < 0.8 and y > 0.4 and y + bh < 0.78:
        name = 'pulse'
    elif y > 0.7:
        name = 'hand'
    else:
        name = 'left' if cx < 0.5 else 'right'
    pieces[name][labels == k] = 1
names = list(pieces)
nearest = np.argmin([cv2.distanceTransform(1 - pieces[n], cv2.DIST_L2, 5) for n in names], axis=0)

os.makedirs(OUT, exist_ok=True)
for i, name in enumerate(names):
    layer = square.copy()
    layer[nearest != i] = 0
    layer[..., :3] = NAVY if name in ('right', 'hand') else RED
    image = Image.fromarray(layer, 'RGBA').resize((SIDE, SIDE), Image.LANCZOS)
    data = np.asarray(image)
    ys, xs = np.nonzero(data[..., 3] > 4)
    box = (int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1)
    image.crop(box).save(os.path.join(OUT, f'{name}.png'), optimize=True)
    if name in ('right', 'hand'):
        dark = data.copy()
        dark[..., :3] = LIGHT_NAVY
        Image.fromarray(dark, 'RGBA').crop(box).save(os.path.join(OUT, f'{name}-dark.png'), optimize=True)
    print(f"  {name}: {{ x: {box[0] / SIDE:.4f}, y: {box[1] / SIDE:.4f}, width: {(box[2] - box[0]) / SIDE:.4f}, height: {(box[3] - box[1]) / SIDE:.4f} }},")

# Écran de démarrage natif : la goutte seule, là où l'animation commence.
drop = Image.open(os.path.join(OUT, 'drop.png'))
splash = Image.new('RGBA', (576, 576), (0, 0, 0, 0))
height = 288
scaled = drop.resize((round(drop.width * height / drop.height), height), Image.LANCZOS)
splash.paste(scaled, ((576 - scaled.width) // 2, (576 - height) // 2), scaled)
splash.save(os.path.join('mobile', 'assets', 'splash-drop.png'), optimize=True)
