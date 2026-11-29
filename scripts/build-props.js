// Génère public/models/props.glb : les objets du décor, convertis depuis les OBJ des packs de assets/ (non versionné) :
//   - « Low Poly Office Set 2 » de VNB-Leo (https://vnbp.itch.io/, usage libre, revente interdite) ;
//   - « Ultimate House Interior », « Ultimate Food Pack » de Quaternius (CC0, https://quaternius.com).
//
// Chaque objet devient un nœud nommé, posé au sol (y = 0), centré en x/z, regardant vers +Z, à l'échelle voulue (fit).
// Les couleurs (palette en texture ou couleur du matériau) sont cuites dans les sommets : un seul matériau pour tout
// le décor. Seules les vraies images (tableaux, écrans) restent en texture.
// Après un changement : npm run props, puis commiter public/models/props.glb.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import { Document, NodeIO } from '@gltf-transform/core';
import { prune, dedup, weld, unpartition } from '@gltf-transform/functions';

// up : axe vertical du fichier ; fit : hauteur (h), largeur (w) ou profondeur (d) voulue en mètres ; turn : quarts de tour ;
// recolor : nouvelle couleur (linéaire) de certains matériaux, par nom ; bake : cuire aussi les textures (atlas de couleurs).
const OFFICE = { dir: 'low_poly_office/OBJ', tex: 'low_poly_office/Textures', up: 'z' };
const HOUSE = { dir: 'ultimate_house_interior/OBJ', up: 'y' };
const FOOD = { dir: 'ultimate_food_pack/OBJ', up: 'y' };
// Junk Food Pack (Quaternius, CC0) : les MTL ne citent pas leur texture, `map` la donne.
const JUNK = { dir: 'junk_food_pack/OBJ', up: 'y' };
// Kenney « Furniture Kit » et KayKit « Furniture Bits » / « Restaurant Bits » (CC0).
const KENNEY = { dir: 'furniture_kit/Models/OBJ format', up: 'y' };
const KAYF = { dir: 'furniture bits/Assets/obj', tex: 'furniture bits/Assets/texture', up: 'y', bake: true };
const KAYR = { dir: 'Restaurant Bits/Assets/obj', tex: 'Restaurant Bits/Assets/textures', up: 'y', bake: true };
const junk = (file, texture, fit) => ({ ...JUNK, file, map: `junk_food_pack/Blender/Textures/${texture}.png`, fit });
export const PROPS = {
  desk: { ...OFFICE, file: 'Desk', fit: { h: 0.76 } },
  officeChair: { ...OFFICE, file: ['Chair_Body', 'Chair_Base'], fit: { h: 1.05 } },
  chair: { ...OFFICE, file: 'Chair_1', fit: { h: 0.9 } },
  pcCase: { ...OFFICE, file: 'Pc_Case', fit: { h: 0.4 } },
  keyboard: { ...OFFICE, file: 'Pc_Keyboard', fit: { w: 0.42 } },
  mouse: { ...OFFICE, file: 'Pc_Mouse', fit: { d: 0.11 } },
  mousePad: { ...OFFICE, file: 'Pc_Mouse_Pad', fit: { w: 0.24 } },
  laptop: { ...OFFICE, file: 'Laptop_Base', fit: { w: 0.36 } },
  tv: { ...OFFICE, file: 'Tv', fit: { w: 1.3 } },
  sofa: { ...OFFICE, file: 'Sofa_1', fit: { w: 1.8 } },
  armchair: { ...OFFICE, file: 'Sofa_1_Alt', fit: { w: 0.95 } },
  sofaSmall: { ...OFFICE, file: 'Sofa_2', fit: { w: 1.5 } },
  coffeeTable: { ...OFFICE, file: 'Coffee_Table', fit: { w: 1.2 } },
  shelves: { ...OFFICE, file: 'Modern_Shelves', fit: { h: 1.6 } },
  shelvesTall: { ...OFFICE, file: 'Shelves', fit: { h: 1.9 } },
  ceilingLamp: { ...OFFICE, file: 'Ceiling_Lamp_2', fit: { w: 1.2 } },
  painting: { ...OFFICE, file: 'Painting', fit: { w: 1.4 } },
  paintingSmall: { ...OFFICE, file: 'Painting_Small', fit: { w: 0.6 } },
  books: { ...OFFICE, file: 'Book_Pile_1', fit: { w: 0.3 } },
  books2: { ...OFFICE, file: 'Book_Pile_2', fit: { w: 0.3 } },
  cactus: { ...OFFICE, file: 'Deco', fit: { h: 0.12 } },
  cactus2: { ...OFFICE, file: 'Deco_3', fit: { h: 0.12 } },
  deskLamp: { ...OFFICE, file: 'Table_Lamp_1', fit: { h: 0.4 } },
  notepad: { ...OFFICE, file: 'Notepad', fit: { d: 0.25 } },
  vent: { ...OFFICE, file: 'Vent', fit: { w: 0.6 } },
  booksAlt: { ...OFFICE, file: 'Book_Pile_1_Alt', fit: { w: 0.3 } },
  books2Alt: { ...OFFICE, file: 'Book_Pile_2_Alt', fit: { w: 0.26 } },
  cactus3: { ...OFFICE, file: 'Deco_2', fit: { h: 0.12 } },
  cactus4: { ...OFFICE, file: 'Deco_4', fit: { h: 0.12 } },
  stickyNote: { ...OFFICE, file: 'Sticky_Note', fit: { w: 0.08 } },
  photo: { ...OFFICE, file: 'Painting_Photo', fit: { w: 0.2 } },
  cabinet: { ...HOUSE, file: 'Drawer_1', fit: { w: 1.1 } },
  barTable: { ...OFFICE, file: 'Table', fit: { h: 1.0 } },
  highStool: { ...OFFICE, file: 'Stool', fit: { h: 0.72 } },
  plantTall: { ...HOUSE, file: 'Houseplant_3', fit: { h: 1.3 } },
  plantBig: { ...HOUSE, file: 'Houseplant_7', fit: { h: 1.2 } },
  plantBush: { ...HOUSE, file: 'Houseplant_1', fit: { h: 0.9 } },
  plantSmall: { ...HOUSE, file: 'Houseplant_5', fit: { h: 0.5 } },
  floorLamp: { ...HOUSE, file: 'Light_Floor1', fit: { h: 1.6 } },
  barStool: { ...HOUSE, file: 'Stool', fit: { h: 0.8 } },
  trash: { ...HOUSE, file: 'Trashcan_Small2', fit: { h: 0.35 } },
  plantDesk: { ...HOUSE, file: 'Houseplant_2', fit: { h: 0.22 } },
  plantSlim: { ...HOUSE, file: 'Houseplant_4', fit: { h: 1.3 } },
  fridge: { ...HOUSE, file: 'Kitchen_Fridge', fit: { w: 0.75 } },
  kitchenSink: { ...HOUSE, file: 'Kitchen_Sink', fit: { w: 0.6 } },
  kitchenDrawers: { ...HOUSE, file: 'Kitchen_2Drawers', fit: { w: 0.6 } },
  carpetRound: { ...HOUSE, file: 'Carpet_Round', fit: { w: 2.4 } },
  // tapis de bureau : gris clair bordé de l'orange Gear (le pack ne les a qu'en rouge sombre)
  carpetRect: { ...HOUSE, file: 'Carpet_1', turn: 1, fit: { w: 3.6 }, recolor: { DarkRed: [0.32, 0.33, 0.36], LightOrange: [0.9, 0.32, 0.08] } },
  apple: { ...FOOD, file: 'Apple', fit: { w: 0.08 } },
  orange: { ...FOOD, file: 'Orange', fit: { w: 0.08 } },
  banana: { ...FOOD, file: 'Banana', fit: { h: 0.16 } },
  coffeeJar: { ...FOOD, file: 'Jar_Large', fit: { h: 0.15 } },
  croissant: { ...FOOD, file: 'Croissant', fit: { w: 0.13 } },
  wine: { ...FOOD, file: 'Bottle1', fit: { h: 0.3 } },
  coffeeMachine: { ...KENNEY, file: 'kitchenCoffeeMachine', turn: 3, fit: { h: 0.36 } }, // bec vers +Z
  microwave: { ...KENNEY, file: 'kitchenMicrowave', fit: { w: 0.48 } },
  toaster: { ...KENNEY, file: 'toaster', fit: { w: 0.26 } },
  coatRack: { ...KENNEY, file: 'coatRackStanding', fit: { h: 1.8 } },
  radio: { ...KENNEY, file: 'radio', fit: { w: 0.3 } },
  laptopOpen: { ...KENNEY, file: 'laptop', fit: { w: 0.34 } },
  boxClosed: { ...KENNEY, file: 'cardboardBoxClosed', fit: { h: 0.42 } },
  boxOpen: { ...KENNEY, file: 'cardboardBoxOpen', fit: { h: 0.42 } },
  blender: { ...KENNEY, file: 'kitchenBlender', fit: { h: 0.32 } },
  rugStripes: { ...KAYF, file: 'rug_rectangle_stripes_A', fit: { w: 3.2 } },
  tableLamp: { ...KAYF, file: 'lamp_table', fit: { h: 0.35 } },
  bookSet: { ...KAYF, file: 'book_set', fit: { w: 0.3 } },
  menu: { ...KAYR, file: 'menu', fit: { h: 0.2 } },
  soda: { ...FOOD, file: 'Soda', fit: { h: 0.16 } },
  donuts: { ...FOOD, file: ['Plate', 'Donut1'], fit: { w: 0.26 } },
  cake: junk('Cake', 'CakeTexture', { w: 0.34 }),
  milkshake: junk('Milkshake', 'milkshake', { h: 0.22 }),
  sodaCan: junk('SodaCan', 'SodaCan', { h: 0.12 }),
  cupcakeCherry: junk('CupcakeCherry', 'CupcakeTexture', { h: 0.1 }),
  donut: junk('Donut', 'DonutTexture', { w: 0.11 }),
  cookie: junk('Cookie', 'CookieTexture', { w: 0.09 }),
  hotdog: junk('Hotdog', 'HotDogTexture', { d: 0.18 }),

  // ---------- thèmes des box (public/themes.js) ----------
  // Les modèles Kenney regardent vers -Z : un demi-tour (turn: 2) les tourne vers +Z comme les autres.
  // chaises de la table de réunion (assise vers +Z)
  chairCushion: { ...KENNEY, file: 'chairCushion', turn: 2, fit: { w: 0.46 } },
  chairModern: { ...KENNEY, file: 'chairModernCushion', turn: 2, fit: { w: 0.46 } },
  chairFrame: { ...KENNEY, file: 'chairModernFrameCushion', turn: 2, fit: { w: 0.46 } },
  chairRounded: { ...KENNEY, file: 'chairRounded', turn: 2, fit: { w: 0.46 } },
  chairGaming: { ...KENNEY, file: 'chairDesk', turn: 2, fit: { h: 1.05 } },
  chairWoodA: { ...KAYF, file: 'chair_A_wood', fit: { h: 0.9 } },
  chairWoodB: { ...KAYF, file: 'chair_B_wood', fit: { h: 0.95 } },
  chairDesign: { ...KAYF, file: 'chair_C', fit: { h: 0.9 } },
  // salon
  sofaLong: { ...KENNEY, file: 'loungeSofaLong', turn: 2, fit: { w: 2.4 } },
  sofaDesign: { ...KENNEY, file: 'loungeDesignSofa', turn: 2, fit: { w: 2.0 } },
  loungeChair: { ...KENNEY, file: 'loungeChair', turn: 2, fit: { w: 0.9 } },
  armchairPillows: { ...KAYF, file: 'armchair_pillows', fit: { w: 0.95 } },
  couchPillows: { ...KAYF, file: 'couch_pillows', fit: { w: 2.0 } },
  couchLarge: { ...HOUSE, file: 'Couch_Large1', fit: { w: 2.2 } },
  tableCoffeeWood: { ...KENNEY, file: 'tableCoffee', turn: 2, fit: { w: 1.1 } },
  tableCoffeeGlass: { ...KENNEY, file: 'tableCoffeeGlass', turn: 2, fit: { w: 1.1 } },
  tableLow: { ...KAYF, file: 'table_low', fit: { w: 1.0 } },
  sideTable: { ...KENNEY, file: 'sideTable', turn: 2, fit: { w: 0.5 } },
  tableRound: { ...HOUSE, file: 'Table_RoundSmall', fit: { h: 0.75 } }, // cafétéria du hall (cafeteria.js)
  // lumières
  lampRound: { ...KENNEY, file: 'lampRoundFloor', turn: 2, fit: { h: 1.6 } },
  lampSquare: { ...KENNEY, file: 'lampSquareFloor', turn: 2, fit: { h: 1.6 } },
  lampStanding: { ...KAYF, file: 'lamp_standing', fit: { h: 1.7 } },
  lampFloor2: { ...HOUSE, file: 'Light_Floor2', fit: { h: 1.7 } },
  chandelier: { ...HOUSE, file: 'Light_Chandelier', fit: { w: 1.1 } },
  crystal: { ...HOUSE, file: 'Light_Icosahedron', fit: { h: 0.5 } },
  // livres et rangements
  bookcase: { ...KENNEY, file: 'bookcaseOpen', turn: 2, fit: { h: 1.9 } },
  bookcaseWide: { ...KENNEY, file: 'bookcaseClosedWide', turn: 2, fit: { h: 1.9 } },
  bookshelf: { ...HOUSE, file: 'Bookshelf', fit: { h: 1.9 } },
  shelfDeco: { ...KAYF, file: 'shelf_B_large_decorated', fit: { w: 1.2 } },
  cabinetDeco: { ...KAYF, file: 'cabinet_medium_decorated', fit: { w: 1.0 } },
  // plantes
  pottedPlant: { ...KENNEY, file: 'pottedPlant', turn: 2, fit: { h: 1.1 } },
  plantPot1: { ...KENNEY, file: 'plantSmall1', turn: 2, fit: { h: 0.35 } },
  plantPot3: { ...KENNEY, file: 'plantSmall3', turn: 2, fit: { h: 0.4 } },
  plantLeafy: { ...HOUSE, file: 'Houseplant_6', fit: { h: 1.0 } },
  plantFern: { ...HOUSE, file: 'Houseplant_8', fit: { h: 0.9 } },
  cactusA: { ...KAYF, file: 'cactus_medium_A', fit: { h: 0.6 } },
  cactusB: { ...KAYF, file: 'cactus_medium_B', fit: { h: 0.7 } },
  // tapis et cadres
  rugRound: { ...KENNEY, file: 'rugRound', turn: 2, fit: { w: 2.4 } },
  rugRect: { ...KENNEY, file: 'rugRectangle', turn: 2, fit: { w: 2.8 } },
  rugOval: { ...KAYF, file: 'rug_oval_A', fit: { w: 2.6 } },
  rugPattern: { ...KAYF, file: 'rug_rectangle_B', fit: { w: 2.6 } },
  carpetHouse: { ...HOUSE, file: 'Carpet_2', fit: { w: 2.6 } },
  frameA: { ...KAYF, file: 'pictureframe_large_A', fit: { w: 1.0 } },
  frameB: { ...KAYF, file: 'pictureframe_large_B', fit: { w: 1.0 } },
  // cuisine et café
  kitchenBar: { ...KENNEY, file: 'kitchenBar', turn: 2, fit: { w: 1.0 } },
  kitchenCabinet: { ...KENNEY, file: 'kitchenCabinet', turn: 2, fit: { w: 0.6 } },
  fridgeLarge: { ...KENNEY, file: 'kitchenFridgeLarge', turn: 2, fit: { h: 1.9 } },
  stoolBar: { ...KENNEY, file: 'stoolBar', turn: 2, fit: { h: 0.75 } },
  // gaming
  speakerTall: { ...KENNEY, file: 'speaker', turn: 2, fit: { h: 1.0 } },
  speakerSmall: { ...KENNEY, file: 'speakerSmall', turn: 2, fit: { h: 0.4 } },
  tvModern: { ...KENNEY, file: 'televisionModern', turn: 2, fit: { w: 1.2 } },
  // médiéval et chalet
  fireplace: { ...HOUSE, file: 'Fireplace', fit: { w: 1.6 } },
  crate: { ...KAYR, file: 'crate', fit: { w: 0.6 } },
  crateCarrots: { ...KAYR, file: 'crate_carrots', fit: { w: 0.6 } },
  crateTomatoes: { ...KAYR, file: 'crate_tomatoes', fit: { w: 0.6 } },
  cauldron: { ...KAYR, file: 'pot_A_stew', fit: { w: 0.6 } },
  jar: { ...KAYR, file: 'jar_A_large', fit: { h: 0.3 } },
};

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const assets = path.join(root, 'assets');
const srgbToLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

const pngs = new Map();
function readPng(file) {
  if (!pngs.has(file)) pngs.set(file, PNG.sync.read(fs.readFileSync(file)));
  return pngs.get(file);
}
/** Couleur (linéaire) d'une texture au point (u, v), sans filtrage. */
function sample(png, u, v) {
  const x = Math.min(png.width - 1, Math.max(0, Math.floor((u - Math.floor(u)) * png.width)));
  const y = Math.min(png.height - 1, Math.max(0, Math.floor((1 - (v - Math.floor(v))) * png.height)));
  const i = (y * png.width + x) * 4;
  return [0, 1, 2].map((k) => srgbToLinear(png.data[i + k] / 255));
}

function readMtl(file, texDir) {
  const mats = {};
  let cur = null;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const [k, ...rest] = line.trim().split(/\s+/);
    if (k === 'newmtl') mats[cur = rest.join(' ')] = { kd: [0.8, 0.8, 0.8] };
    else if (k === 'Kd' && cur) mats[cur].kd = rest.map(Number);
    else if (k === 'map_Kd' && cur) {
      const name = path.basename(rest.join(' ')).replace(/(\.png)+$/i, '.png'); // « Paintings.png.png » dans le pack
      const candidates = [path.join(path.dirname(file), name), texDir && path.join(texDir, name)].filter(Boolean);
      mats[cur].map = candidates.find((f) => fs.existsSync(f));
    }
  }
  return mats;
}

/** OBJ (un ou plusieurs fichiers assemblés) -> { baked: positions, normales, couleurs ; textured: { image: positions, normales, uv } }. */
function readObj(spec) {
  const baked = { pos: [], nor: [], col: [] }, textured = {};
  for (const f of [].concat(spec.file)) readObjFile(spec, path.join(assets, spec.dir, `${f}.obj`), baked, textured);
  return { baked, textured };
}

function readObjFile(spec, file, baked, textured) {
  const text = fs.readFileSync(file, 'utf8');
  const mtlName = /^mtllib\s+(.+)$/m.exec(text)?.[1].trim();
  const mats = mtlName ? readMtl(path.join(path.dirname(file), mtlName), spec.tex && path.join(assets, spec.tex)) : {};
  const v = [], vt = [], vn = [];
  let mat = null;
  const up = spec.up === 'z' ? ([x, y, z]) => [x, z, -y] : (p) => p;
  for (const line of text.split(/\r?\n/)) {
    const [k, ...r] = line.trim().split(/\s+/);
    if (k === 'v') v.push(up(r.slice(0, 3).map(Number)));
    else if (k === 'vt') vt.push(r.slice(0, 2).map(Number));
    else if (k === 'vn') vn.push(up(r.slice(0, 3).map(Number)));
    else if (k === 'usemtl') {
      mat = mats[r.join(' ')] ?? { kd: [0.8, 0.8, 0.8] };
      if (spec.recolor?.[r.join(' ')]) mat = { ...mat, kd: spec.recolor[r.join(' ')] };
      if (spec.map) mat = { ...mat, map: path.join(assets, spec.map) };
    }
    else if (k === 'f') {
      const corners = r.map((c) => c.split('/').map((s) => (s ? parseInt(s, 10) : 0)));
      const at = (arr, i) => arr[i > 0 ? i - 1 : arr.length + i];
      const isImage = mat?.map && !spec.bake && !/palette/i.test(path.basename(mat.map));
      for (let i = 1; i < corners.length - 1; i++) {
        for (const [pi, ti, ni] of [corners[0], corners[i], corners[i + 1]]) {
          const p = at(v, pi), n = ni ? at(vn, ni) : [0, 1, 0], t = ti ? at(vt, ti) : [0, 0];
          if (isImage) {
            const g = (textured[mat.map] ??= { pos: [], nor: [], uv: [] });
            g.pos.push(...p); g.nor.push(...n); g.uv.push(t[0], 1 - t[1]);
          } else {
            const c = mat?.map ? sample(readPng(mat.map), t[0], t[1]) : mat?.kd ?? [0.8, 0.8, 0.8];
            baked.pos.push(...p); baked.nor.push(...n); baked.col.push(...c);
          }
        }
      }
    }
  }
}

/** Pose au sol, centre en x/z, met à l'échelle demandée. */
function normalize(groups, fit, turn = 0) {
  const all = [groups.baked.pos, ...Object.values(groups.textured).map((g) => g.pos)];
  const rot = (arr, nor) => {
    for (let q = 0; q < turn; q++) for (let i = 0; i < arr.length; i += 3) [arr[i], arr[i + 2]] = [arr[i + 2], -arr[i]];
  };
  for (const g of [groups.baked, ...Object.values(groups.textured)]) { rot(g.pos); rot(g.nor); }
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const a of all) for (let i = 0; i < a.length; i++) { mn[i % 3] = Math.min(mn[i % 3], a[i]); mx[i % 3] = Math.max(mx[i % 3], a[i]); }
  const size = { w: mx[0] - mn[0], h: mx[1] - mn[1], d: mx[2] - mn[2] };
  const [axis, want] = Object.entries(fit)[0];
  const s = want / size[axis];
  const off = [(mn[0] + mx[0]) / 2, mn[1], (mn[2] + mx[2]) / 2];
  for (const a of all) for (let i = 0; i < a.length; i++) a[i] = (a[i] - off[i % 3]) * s;
  return { w: size.w * s, h: size.h * s, d: size.d * s };
}

const doc = new Document();
const buffer = doc.createBuffer();
const scene = doc.createScene('props');
const bakedMat = doc.createMaterial('baked').setRoughnessFactor(0.8).setMetallicFactor(0);
const imageMats = new Map();
const acc = (type, arr) => doc.createAccessor().setType(type).setArray(new Float32Array(arr)).setBuffer(buffer);

const report = [];
for (const [name, spec] of Object.entries(PROPS)) {
  const groups = readObj(spec);
  const size = normalize(groups, spec.fit, spec.turn);
  const mesh = doc.createMesh(name);
  if (groups.baked.pos.length) {
    mesh.addPrimitive(doc.createPrimitive().setMaterial(bakedMat)
      .setAttribute('POSITION', acc('VEC3', groups.baked.pos))
      .setAttribute('NORMAL', acc('VEC3', groups.baked.nor))
      .setAttribute('COLOR_0', acc('VEC3', groups.baked.col)));
  }
  for (const [img, g] of Object.entries(groups.textured)) {
    if (!imageMats.has(img)) {
      const tex = doc.createTexture(path.basename(img)).setImage(fs.readFileSync(img)).setMimeType('image/png');
      imageMats.set(img, doc.createMaterial(path.basename(img, '.png')).setBaseColorTexture(tex).setRoughnessFactor(0.8).setMetallicFactor(0));
    }
    mesh.addPrimitive(doc.createPrimitive().setMaterial(imageMats.get(img))
      .setAttribute('POSITION', acc('VEC3', g.pos))
      .setAttribute('NORMAL', acc('VEC3', g.nor))
      .setAttribute('TEXCOORD_0', acc('VEC2', g.uv)));
  }
  scene.addChild(doc.createNode(name).setMesh(mesh));
  report.push(`${name} ${size.w.toFixed(2)}x${size.h.toFixed(2)}x${size.d.toFixed(2)}`);
}

await doc.transform(weld(), dedup(), prune(), unpartition());
const dest = path.join(root, 'public', 'models', 'props.glb');
fs.writeFileSync(dest, await new NodeIO().writeBinary(doc));
console.log(report.join('\n'));
console.log(`${path.relative(root, dest)} : ${Object.keys(PROPS).length} objets, ${(fs.statSync(dest).size / 1024).toFixed(0)} Ko`);
