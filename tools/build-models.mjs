// Turns the CC0 KayKit packs into the small, game-ready GLBs in public/models.
// Usage: node tools/build-models.mjs <folder containing the three cloned KayKit repos>
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, resample, quantize } from '@gltf-transform/functions';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.argv[2] ?? '');
const adv = `${root}/KayKit-Character-Pack-Adventures-1.0/addons/kaykit_character_pack_adventures`;
const skel = `${root}/KayKit-Character-Pack-Skeletons-1.0/addons/kaykit_character_pack_skeletons`;
const dung = `${root}/KayKit-Dungeon-Remastered-1.0/addons/kaykit_dungeon_remastered/Assets/gltf`;
const out = path.resolve(import.meta.dirname, '../public/models');
fs.mkdirSync(out, { recursive: true });

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

// Only what the game plays.
const PLAYER = ['Idle', 'Running_A', 'Walking_A', 'Walking_Backwards', 'Running_Strafe_Left', 'Running_Strafe_Right', '1H_Ranged_Aiming', '1H_Ranged_Shoot', '1H_Ranged_Reload',
  '1H_Melee_Attack_Slice_Diagonal', 'Dodge_Forward', 'Dodge_Backward', 'Dodge_Left', 'Dodge_Right', 'Hit_A', 'Death_A', 'Interact', 'Use_Item'];
const BULL = ['Idle', '2H_Melee_Idle', 'Running_B', 'Walking_C', '2H_Melee_Attack_Chop', '2H_Melee_Attack_Slice', '2H_Melee_Attack_Spin', 'Hit_B', 'Death_A', 'Cheer'];
const SKEL = ['Idle_Combat', 'Idle_B', 'Walking_D_Skeletons', 'Running_C', 'Running_A', 'Walking_Backwards', '1H_Melee_Attack_Chop', '1H_Melee_Attack_Slice_Diagonal',
  'Dualwield_Melee_Attack_Slice', 'Spellcast_Shoot', 'Hit_A', 'Hit_B', 'Blocking', 'Block_Hit', 'Death_C_Skeletons', 'Skeletons_Inactive_Floor_Pose', 'Skeletons_Awaken_Floor'];

// No mesh compression: its decoder is WebAssembly, which some hosts forbid.
async function convert(src, name, keepAnims, dropMeshes = [], keepPivots = false) {
  const doc = await io.read(src);
  if (keepAnims) {
    const seen = new Set();
    for (const a of doc.getRoot().listAnimations()) {
      if (keepAnims.includes(a.getName())) seen.add(a.getName());
      else { a.listChannels().forEach((c) => c.dispose()); a.listSamplers().forEach((s) => s.dispose()); a.dispose(); }
    }
    const missing = keepAnims.filter((n) => !seen.has(n));
    if (missing.length) console.warn(name, 'missing animations', missing);
  }
  for (const n of doc.getRoot().listNodes()) if (dropMeshes.includes(n.getName())) n.setMesh(null);
  if (keepAnims) {
    // The IK helper bones are already baked into the limbs, so their tracks are dead weight.
    for (const a of doc.getRoot().listAnimations()) for (const c of a.listChannels()) {
      if (/IK|control-/.test(c.getTargetNode()?.getName() ?? '') || c.getTargetPath() === 'scale') { c.getSampler()?.dispose(); c.dispose(); }
    }
    // Positions stay unquantized: that keeps one shared skin per character, so the game can merge its parts.
    await doc.transform(dedup(), resample(), prune({ keepLeaves: true }), quantize({ pattern: /^(NORMAL|TEXCOORD|JOINTS|WEIGHTS)(_\d+)?$/ }));
  } else if (keepPivots) {
    await doc.transform(dedup(), prune({ keepLeaves: true }));
  } else {
    await doc.transform(dedup(), prune({ keepLeaves: true }), quantize());
  }
  await io.write(`${out}/${name}.glb`, doc);
  console.log(name.padEnd(20), (fs.statSync(`${out}/${name}.glb`).size / 1024).toFixed(0) + ' KB');
}

await convert(`${adv}/Characters/gltf/Rogue_Hooded.glb`, 'rogue', PLAYER, ['2H_Crossbow', 'Throwable', 'Knife_Offhand']);
await convert(`${adv}/Characters/gltf/Barbarian.glb`, 'bull', BULL, ['Mug', '1H_Axe', '1H_Axe_Offhand', 'Barbarian_Round_Shield', 'Barbarian_Hat', 'Barbarian_Head']);
// All four skeletons share one rig, so only the first carries the animations.
for (const k of ['Minion', 'Rogue', 'Warrior', 'Mage']) await convert(`${skel}/Characters/gltf/Skeleton_${k}.glb`, `skeleton_${k.toLowerCase()}`, k === 'Minion' ? SKEL : []);
for (const k of ['Skeleton_Blade', 'Skeleton_Axe', 'Skeleton_Shield_Large_A', 'Skeleton_Staff']) await convert(`${skel}/Assets/gltf/${k}.gltf`, k.toLowerCase());
await convert(`${adv}/Assets/gltf/arrow.gltf`, 'bolt');
for (const k of ['torch', 'torch_mounted', 'barrel_large', 'box_large', 'crates_stacked', 'keg', 'key', 'candle_triple', 'rubble_half', 'sword_shield_broken']) await convert(`${dung}/${k}.gltf.glb`, k);
// Quantizing would move the lid's pivot off its hinge.
await convert(`${dung}/chest.glb`, 'chest', null, [], true);
await convert(`${dung}/chest_gold.glb`, 'chest_gold', null, [], true);
