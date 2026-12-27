// Option catalogue for both cars. Colour hex values are visual approximations of the factory shades.
export const FINISH = {
  uni:    { n: 'Brillant uni', metal: 0, rough: .42, cc: 1, ccr: .03, flake: 0 },
  metal:  { n: 'Métallisé', metal: .55, rough: .34, cc: 1, ccr: .03, flake: .55 },
  perle:  { n: 'Perlé', metal: .35, rough: .3, cc: 1, ccr: .025, flake: .35 },
  cristal:{ n: 'Cristal', metal: .7, rough: .28, cc: 1, ccr: .02, flake: .9 },
  mat:    { n: 'Mat', metal: .45, rough: .52, cc: .12, ccr: .55, flake: .25 },
  satin:  { n: 'Satiné', metal: .6, rough: .38, cc: .3, ccr: .32, flake: .25 },
  chrome: { n: 'Chrome teinté', metal: 1, rough: .06, cc: 1, ccr: .02, flake: 0 },
};
const p = (id, n, c, f = 'metal', c2) => ({ id, n, c, f, c2 });
export const PAINTS = {
  rs6: [
    p('nardo', 'Gris Nardo', '#74787b', 'uni'), p('nogaro', 'Bleu Nogaro', '#0a3fa8', 'perle', '#2b1f9c'), p('mythos', 'Noir Mythos', '#07080a'),
    p('sebring', 'Noir Sebring', '#050608', 'cristal'), p('daytona', 'Gris Daytona', '#3b3f45', 'perle'), p('glacier', 'Blanc Glacier', '#e6eaec', 'metal'),
    p('ibis', 'Blanc Ibis', '#eceeed', 'uni'), p('florett', 'Argent Florett', '#a7acb1'), p('tango', 'Rouge Tango', '#7e0a10', 'metal', '#3a0208'),
    p('misano', 'Rouge Misano', '#a00a12', 'perle', '#4d0008'), p('navarra', 'Bleu Navarra', '#0b2348'), p('ascari', 'Bleu Ascari', '#0f3d86'),
    p('goodwood', 'Vert Goodwood', '#0f2b22', 'perle', '#0a3d45'), p('sonoma', 'Vert Sonoma', '#3c4b3a'), p('java', 'Vert Java', '#2f8f1d', 'uni'),
    p('dew', 'Argent Dew mat', '#a9adb0', 'mat'), p('daymat', 'Gris Daytona mat', '#3d4147', 'mat'), p('sebmat', 'Noir Sebring mat', '#0c0d10', 'mat'),
    p('merlin', 'Violet Merlin', '#2a0f4d', 'perle', '#5a1240'), p('ipanema', 'Brun Ipanema', '#33221a'),
  ],
  svj: [
    p('alceo', 'Verde Alceo mat', '#3f8f19', 'mat'), p('mantis', 'Verde Mantis', '#4fae0f', 'perle', '#b0d010'), p('ithaca', 'Verde Ithaca', '#7fc21b', 'perle', '#d0e030'),
    p('orion', 'Giallo Orion', '#e6a800', 'perle', '#ffd84a'), p('inti', 'Giallo Inti', '#f0b400', 'perle', '#ffcf30'), p('atlas', 'Arancio Atlas', '#e04a00', 'perle', '#ff8a10'),
    p('argos', 'Arancio Argos', '#d63c05', 'perle', '#ff6a1a'), p('bia', 'Rosso Bia', '#b00810', 'perle', '#5a0010'), p('mars', 'Rosso Mars', '#c40d10', 'uni'),
    p('efesto', 'Rosso Efesto', '#6d060c', 'cristal', '#2c0004'), p('cepheus', 'Blu Cepheus', '#1a8fd6', 'perle', '#3fd0e0'), p('uranus', 'Blu Uranus', '#0b57c4', 'perle', '#1230a0'),
    p('nila', 'Blu Nila', '#0b1e8c', 'perle', '#2a0f90'), p('aegir', 'Blu Aegir', '#10375c', 'metal'), p('viola', 'Viola Aletheia', '#4a1377', 'perle', '#9a1a80'),
    p('pasifae', 'Viola Pasifae', '#2d0f55', 'perle', '#6a1590'), p('isis', 'Bianco Isis', '#eef0ee', 'uni'), p('siderale', 'Bianco Siderale', '#dfe6ea', 'perle', '#bcd0ff'),
    p('noctis', 'Nero Noctis', '#040405', 'uni'), p('nemesis', 'Nero Nemesis mat', '#0c0c0e', 'mat'), p('pegaso', 'Nero Pegaso', '#07070a', 'cristal'),
    p('telesto', 'Grigio Telesto', '#7c8285', 'uni'), p('lynx', 'Grigio Lynx', '#565c60'), p('titans', 'Grigio Titans mat', '#5b5f62', 'mat'), p('apus', 'Bronzo Apus', '#5a3a1c', 'mat'),
  ],
};
const c = (id, n, hex, m = 0, r = .35) => ({ id, n, c: hex, m, r });
export const RIM_COL = [
  c('noir', 'Noir brillant', '#0a0a0b', .4, .16), c('noirmat', 'Noir mat', '#101011', .3, .55), c('titane', 'Gris titane', '#4b4e52', .85, .34), c('argent', 'Argent brillant', '#b9bcc0', .9, .22),
  c('poli', 'Aluminium poli', '#d6d8da', 1, .1), c('bronze', 'Bronze satiné', '#6b4a26', .9, .34), c('or', 'Or Leggera', '#b98a35', .95, .28), c('champ', 'Champagne', '#a8977a', .9, .28),
  c('blanc', 'Blanc rallye', '#e4e5e4', 0, .3), c('rouge', 'Rouge', '#a20c10', .2, .25), c('bleu', 'Bleu', '#0d3f9a', .3, .25), c('carbone', 'Carbone forgé', 'carbon', 0, .3),
];
export const RIMS = [
  { id: 'rs', n: 'Trapèze 5 branches 22"', car: 'rs6' }, { id: 'rs7', n: 'V-spoke Evo 22"', car: 'rs6' }, { id: 'sc20', n: 'Rotor SC 21"' }, { id: 'perf10', n: 'Performance 10 branches' },
  { id: 'rst', n: 'Monobloc RS-T' }, { id: 'mono', n: 'Turbine mono-écrou', car: 'svj' }, { id: 'leirion', n: 'Leirion forgée', car: 'svj' }, { id: 'sian', n: 'Sián carbone', car: 'svj' },
  { id: 'vossen5', n: 'Vossen 5 branches concave' }, { id: 'vossen9', n: 'Vossen multi-branches' }, { id: 'bbs', n: 'BBS LM 3 pièces' },
];
export const CALIPERS = [c('noir', 'Noir brillant', '#0b0b0c'), c('rouge', 'Rouge', '#a80a0e'), c('gris', 'Gris anthracite', '#43474b'), c('bleu', 'Bleu', '#0b4db3'), c('jaune', 'Jaune', '#e8b400'), c('orange', 'Orange', '#e25a05'),
  c('vert', 'Vert', '#3fa312'), c('or', 'Or', '#a97c2c', .8, .3), c('argent', 'Argent', '#b9bdc1', .8, .3), c('violet', 'Violet', '#4a158a'), c('blanc', 'Blanc', '#e6e6e4'), c('bronze', 'Bronze', '#6d4a28', .8, .35)];
export const TIRE_TXT = [c('off', 'Sans marquage', null), c('blanc', 'Blanc', '#e8e8e6'), c('jaune', 'Jaune', '#f0c000'), c('rouge', 'Rouge', '#d01010'), c('bleu', 'Bleu', '#2468e0'), c('vert', 'Vert', '#4cc020'), c('orange', 'Orange', '#f07000'), c('violet', 'Violet', '#8a3be0'), c('rose', 'Rose', '#e85a9a')];
export const TRIM_EXT = [c('noir', 'Noir brillant', '#08090a', 0, .12), c('carbone', 'Carbone brillant', 'carbon'), c('carbmat', 'Carbone mat', 'carbon', 0, .6), c('alu', 'Aluminium mat', '#a9adb1', .9, .42), c('body', 'Ton carrosserie', 'body'), c('forge', 'Carbone forgé', 'forged')];
export const LEATHER = [c('noir', 'Noir', '#29292b'), c('gris', 'Gris Jet', '#3c4043'), c('argent', 'Gris Diamant', '#9da0a1'), c('blanc', 'Blanc Polaire', '#d8d6cf'), c('creme', 'Crème Leda', '#c9b999'), c('cognac', 'Cognac', '#7d4522'), c('brun', 'Brun Muscat', '#4a2a1b'),
  c('rouge', 'Rouge Ala', '#8c0f14'), c('bordeaux', 'Bordeaux', '#4a0c16'), c('orange', 'Orange Leonis', '#c8501a'), c('hermes', 'Orange sellier Hermès', '#b2551a'), c('jaune', 'Jaune Taurus', '#d2a21c'), c('bleu', 'Bleu Delphinus', '#1c3f73'), c('vert', 'Vert Fauns', '#4f8f1f'), c('nuit', 'Bleu nuit', '#121c33')];
export const SEATS = [{ id: 'lisse', n: 'Cuir Valcona lisse' }, { id: 'losange', n: 'Surpiqûre losange' }, { id: 'nid', n: 'Nid d’abeilles RS' }, { id: 'perf', n: 'Perforé' }, { id: 'alcan', n: 'Alcantara' }, { id: 'coque', n: 'Bandes sport' }];
export const TRIMS = [c('carbone', 'Carbone', 'carbon'), c('forge', 'Carbone forgé', 'forged'), c('alu', 'Aluminium brossé', '#8f9296', 1, .36), c('piano', 'Laque noire', '#060607', 0, .08), c('bois', 'Noyer pores ouverts', 'wood'), c('body', 'Ton carrosserie', 'body')];
export const BELTS = [c('noir', 'Noir', '#1c1c1e'), c('rouge', 'Rouge Express', '#a30d12'), c('jaune', 'Jaune', '#d6a310'), c('vert', 'Vert', '#3f9a18'), c('bleu', 'Bleu', '#1a4a9a'), c('orange', 'Orange', '#cf5410'), c('gris', 'Gris', '#6a6e71'), c('blanc', 'Blanc', '#d0d0cc')];
export const AMBIENT = [c('off', 'Éteint', null), c('rouge', 'Rouge', '#ff1a10'), c('orange', 'Ambre', '#ff7a14'), c('chaud', 'Blanc chaud', '#ffb36a'), c('blanc', 'Blanc froid', '#dce8ff'), c('bleu', 'Bleu', '#1f6bff'), c('cyan', 'Cyan', '#16d8ff'), c('vert', 'Vert', '#30ff40'), c('violet', 'Violet', '#9a2bff'), c('rose', 'Magenta', '#ff28a0')];
export const EXH = [c('noir', 'Noir RS', '#0b0b0c', .6, .25), c('chrome', 'Chrome', '#c9cbcd', 1, .08), c('titane', 'Titane bleui', 'titan', 1, .22), c('carbone', 'Carbone', 'carbon'), c('or', 'Or', '#b98a35', 1, .2)];
export const TINT = [{ id: 'clair', n: 'Clair', v: .22 }, { id: 'usine', n: 'Privacy', v: .55 }, { id: 'fonce', n: 'Foncé 20 %', v: .8 }, { id: 'limo', n: 'Limousine 5 %', v: .95 }];

// Power figures: manufacturer data for factory cars; tuner outputs are indicative.
export const PACKS = {
  rs6: [
    { id: 'stock', n: 'RS6 Avant', by: 'Audi Sport', hp: 600, nm: 800, kg: 2150, vmax: 305, z: 3.6, d: 'V8 4.0 TFSI biturbo de série.' },
    { id: 'perf', n: 'RS6 performance', by: 'Audi Sport', hp: 630, nm: 850, kg: 2140, vmax: 305, z: 3.4, d: 'Turbos agrandis, insonorisation allégée.' },
    { id: 'abt', n: 'RS6-R', by: 'ABT Sportsline', hp: 740, nm: 920, kg: 2130, vmax: 320, z: 3.2, ind: 1, d: 'Lames avant carbone, jupes, diffuseur, 4 sorties.' },
    { id: 'mtm', n: 'Stage 3', by: 'MTM', hp: 800, nm: 1040, kg: 2135, vmax: 335, z: 3.0, ind: 1, d: 'Kit aéro discret, ligne inox à valves.' },
    { id: 'gt', n: 'Pack GT', by: 'Carbone intégral', hp: 660, nm: 850, kg: 2070, vmax: 305, z: 3.3, ind: 1, d: 'Aileron double lame, diffuseur, bas de caisse larges.' },
  ],
  svj: [
    { id: 'stock', n: 'Aventador SVJ', by: 'Lamborghini', hp: 770, nm: 720, kg: 1575, vmax: 352, z: 2.8, d: 'V12 6.5 atmosphérique, ALA 2.0.' },
    { id: 's63', n: 'SVJ 63', by: 'Lamborghini', hp: 770, nm: 720, kg: 1570, vmax: 352, z: 2.8, d: 'Série 63 exemplaires, toit et capot carbone.' },
    { id: 'roadster', n: 'SVJ Roadster', by: 'Lamborghini', hp: 770, nm: 720, kg: 1625, vmax: 352, z: 2.9, d: 'Toit amovible retiré, cheveux au vent.' },
    { id: 'gintani', n: 'Biturbo large', by: 'Gintani', hp: 1300, nm: 1350, kg: 1640, vmax: 370, z: 2.4, ind: 1, d: 'Double turbo, élargisseurs carbone, sorties titane.' },
  ],
};
export const DEFAULT = {
  rs6: { car: 'rs6', pack: 'stock', paint: 'nardo', custom: null, finish: null, rim: 'rs', rimMain: 'noir', rimAcc: 'noir', rimSize: 1, caliper: 'rouge', tire: 'off', trimExt: 'noir', roof: 'body', mirrors: 'noir', badge: 'noir', tint: 'usine', exh: 'noir', height: 0,
    leather: 'noir', accent: 'rouge', stitch: 'rouge', seat: 'nid', trim: 'carbone', belts: 'noir', ambient: 'rouge', wheel: 'noir', plate: 'RS6 MC', drl: 'blanc' },
  svj: { car: 'svj', pack: 'stock', paint: 'mantis', custom: null, finish: null, rim: 'leirion', rimMain: 'noir', rimAcc: 'noir', rimSize: 1, caliper: 'vert', tire: 'blanc', trimExt: 'carbmat', roof: 'body', mirrors: 'carbone', badge: 'noir', tint: 'clair', exh: 'titane', height: 0,
    leather: 'noir', accent: 'vert', stitch: 'vert', seat: 'losange', trim: 'carbone', belts: 'vert', ambient: 'vert', wheel: 'noir', plate: 'SVJ 63', drl: 'blanc' },
};
/** Bodywork, apart from the preparation of the engine. 'pack': the one that goes with the preparation. */
export const KITS = {
  rs6: [{ id: 'pack', n: 'Selon la préparation' }, { id: 'usine', n: 'Usine' }, { id: 'large', n: 'Élargi carbone' }, { id: 'abt', n: 'Lame et diffuseur ABT' }, { id: 'mtm', n: 'Discret MTM' }, { id: 'gt', n: 'GT double aileron' }],
  svj: [{ id: 'pack', n: 'Selon la préparation' }, { id: 'usine', n: 'Usine' }, { id: 'large', n: 'Élargi carbone' }, { id: 'gintani', n: 'Panneaux carbone Gintani' }],
};
/** What every plate starts from. plateX and plateY: centimetres from the chosen place. plateSize: percent. plateTilt: degrees, + looks up. */
const PLATE = { plateCode: 'A', plateLook: 'blanc', plateF: 'centre', plateR: 'centre', plateFmt: 'long', plateFmtR: 'long', plateHold: 'cadre', plateX: 0, plateY: 0, plateSize: 100, plateTilt: 0 };
for (const k in DEFAULT) Object.assign(DEFAULT[k], { kit: 'pack', duo: 'plein', ledC: null, ledI: 70, ledMode: 'fixe', ledSpeed: 40, ledWhen: 'auto', ledZ: 'ensemble', plateStyle: 'mc', rack: 'sans', strap: 'sans', dash: 'sans', ...PLATE });
/** Ready-made cars. */
const NOIR = { custom: null, finish: 'mat', roof: 'body', mirrors: 'carbone', trimExt: 'forge', kit: 'large', rimMain: 'noirmat', rimAcc: 'noir', caliper: 'noir', tire: 'off', badge: 'noir', exh: 'noir', drl: 'blanc', leather: 'hermes', accent: 'hermes', duo: 'haut', stitch: 'creme', wheel: 'noir', trim: 'forge', belts: 'noir', ambient: 'orange', plateStyle: 'ae', plateLook: 'blanc' };
export const READY = {
  rs6: [{ id: 'noir', n: 'Noir mat, cuir Hermès', c: { ...NOIR, paint: 'sebmat', rim: 'rs7', seat: 'nid', tint: 'fonce', height: 1.5, roof: 'pano', plate: '606', plateCode: 'R', plateF: 'decale' } }, { id: 'usine', n: 'Sortie d’usine', c: {} }],
  svj: [{ id: 'noir', n: 'Noir mat, cuir Hermès', c: { ...NOIR, paint: 'nemesis', rim: 'leirion', seat: 'losange', tint: 'usine', height: .5, plate: '63', plateCode: 'S', plateR: 'bas', plateFmtR: 'court' } }, { id: 'usine', n: 'Sortie d’usine', c: {} }],
};
export const byId = (l, id) => l.find((x) => x.id === id) || l[0];
