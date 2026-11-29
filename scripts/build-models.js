// Génère public/models/characters.glb à partir des packs « Ultimate Modular Men » et « Ultimate Modular Women »
// de Quaternius (licence CC0, https://quaternius.com), attendus dans assets/ (non versionné).
//
// Dans un même pack, tous les personnages ont exactement le même squelette (mêmes os, même pose de liaison) :
// le fichier produit a donc une scène par pack ('men', 'women'), avec un seul squelette et toutes les pièces
// (Head_*, Body_*, Legs_*, Feet_*) liées à lui. humans.js assemble un personnage en choisissant une pièce de chaque
// sorte. Les clips de CLIPS sont repris du premier personnage du pack (préfixés M_ ou F_).
// Après un changement : npm run models, puis commiter public/models/characters.glb.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { mergeDocuments, prune, dedup, quantize, resample, unpartition } from '@gltf-transform/functions';

const PACKS = [
  { scene: 'men', prefix: 'M_', dir: 'ultimate_modular_men' },
  { scene: 'women', prefix: 'F_', dir: 'ultimate_modular_women' },
];
const CLIPS = ['Idle_Neutral', 'Walk', 'Run'];
const KINDS = { Head: 'Head', Body: 'Body', Legs: 'Legs', Pants: 'Legs', Feet: 'Feet' }; // suffixe du nœud -> sorte de pièce

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const out = new Document();
out.createBuffer();

for (const pack of PACKS) {
  const dir = path.join(root, 'assets', pack.dir, 'Individual Characters', 'glTF');
  if (!fs.existsSync(dir)) throw new Error(`${dir} introuvable : télécharger le pack Quaternius dans assets/.`);
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.gltf')).sort();
  const firstScene = out.getRoot().listScenes().length;
  const firstAnim = out.getRoot().listAnimations().length;
  for (const f of files) mergeDocuments(out, await io.read(path.join(dir, f)));
  const scenes = out.getRoot().listScenes().slice(firstScene);

  // Scène de base : celle du premier personnage. Ses os et sa peau servent à toutes les pièces du pack.
  const base = scenes[0];
  base.setName(pack.scene);
  const armature = base.listChildren()[0];
  const skin = armature.listChildren().find((n) => n.getSkin()).getSkin();
  const baseNodes = new Set();
  base.traverse((n) => baseNodes.add(n));

  scenes.forEach((scene, i) => {
    const outfit = files[i].replace('.gltf', '').replace(/_/g, '');
    for (const node of [...scene.listChildren()[0].listChildren()]) {
      if (!node.getMesh()) continue;
      const kind = KINDS[node.getName().split('_').pop()];
      if (!kind || !node.getSkin()) { node.dispose(); continue; } // armes, sac à dos
      node.setName(`${pack.prefix}${kind}_${outfit}`);
      node.setSkin(skin);
      if (scene !== base) armature.addChild(node);
    }
  });

  for (const anim of out.getRoot().listAnimations().slice(firstAnim)) {
    const own = anim.listChannels().every((c) => baseNodes.has(c.getTargetNode()));
    if (!own || !CLIPS.includes(anim.getName())) {
      anim.listSamplers().forEach((s) => s.dispose()); // sinon leurs accessors survivent à prune
      anim.dispose();
      continue;
    }
    anim.setName(pack.prefix + anim.getName());
    for (const c of anim.listChannels()) if (c.getTargetPath() === 'scale') { c.getSampler().dispose(); c.dispose(); }
  }
  // Scènes des autres personnages : leurs pièces sont passées sur la base, leurs squelettes ne servent plus.
  for (const scene of scenes.slice(1)) {
    const dead = [];
    scene.traverse((n) => { if (!n.getMesh()) dead.push(n); });
    dead.forEach((n) => n.dispose());
    scene.dispose();
  }
}

out.getRoot().setDefaultScene(out.getRoot().listScenes()[0]);
// Positions non quantifiées : quantize() replierait leur déquantage dans les matrices de liaison, ce qui fausse
// skeleton.pose() côté navigateur. Normales et poids peuvent l'être.
await out.transform(resample(), prune(), dedup(), quantize({ pattern: /^(NORMAL|WEIGHTS_0)$/ }), unpartition());
for (const a of out.getRoot().listAccessors()) if (a.listParents().length === 1) a.dispose(); // anciens attributs laissés par quantize

const dest = path.join(root, 'public', 'models', 'characters.glb');
fs.mkdirSync(path.dirname(dest), { recursive: true });
fs.writeFileSync(dest, await io.writeBinary(out));
const parts = out.getRoot().listNodes().filter((n) => n.getMesh()).length;
console.log(`${path.relative(root, dest)} : ${parts} pièces, clips ${out.getRoot().listAnimations().map((a) => a.getName()).join(', ')}, ${(fs.statSync(dest).size / 1024).toFixed(0)} Ko`);
