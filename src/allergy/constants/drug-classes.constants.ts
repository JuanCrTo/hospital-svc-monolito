/**
 * Catálogo base de familias farmacológicas para detectar reactividad cruzada de alergias.
 *
 * - `ingredients`: principios activos (normalizados: minúsculas, sin tildes) que pertenecen a la familia.
 * - `synonyms`: cómo suele registrarse la alergia a la familia completa ("penicilinas", "sulfas", "AINEs"...).
 * - `parent`: familia superior. Misma familia (o descendiente de la familia alérgica) ⇒ conflicto `drug_class`;
 *   familias distintas con el mismo ancestro ⇒ `related_class` (p. ej. penicilina ↔ cefalosporina, ~1–2 %).
 *
 * Es un punto de partida clínico, no exhaustivo: amplíelo siguiendo la clasificación ATC (OMS), que mapea desde CUM/INVIMA.
 * Cualquier cambio debe revisarlo el comité de farmacia; las pruebas unitarias cubren los casos críticos.
 */
export interface DrugClass {
  code: string
  name: string
  parent?: string
  synonyms: string[]
  ingredients: string[]
}

export const DRUG_CLASSES: DrugClass[] = [
  // ── Betalactámicos ──────────────────────────────────────────────
  {
    code: 'betalactamicos',
    name: 'Betalactámicos',
    synonyms: ['betalactamicos', 'betalactamico', 'beta lactamicos', 'beta lactamico', 'betalactam', 'beta lactams', 'beta lactam'],
    ingredients: []
  },
  {
    code: 'penicilinas',
    name: 'Penicilinas',
    parent: 'betalactamicos',
    synonyms: ['penicilina', 'penicilinas', 'penicillin', 'penicillins'],
    ingredients: [
      'amoxicilina',
      'amoxicillin',
      'ampicilina',
      'ampicillin',
      'bencilpenicilina',
      'penicilina g',
      'penicilina benzatinica',
      'penicilina procainica',
      'penicilina cristalina',
      'fenoximetilpenicilina',
      'penicilina v',
      'dicloxacilina',
      'oxacilina',
      'nafcilina',
      'piperacilina',
      'ticarcilina',
      'sultamicilina',
      'cloxacilina',
      'flucloxacilina'
    ]
  },
  {
    code: 'cefalosporinas',
    name: 'Cefalosporinas',
    parent: 'betalactamicos',
    synonyms: ['cefalosporina', 'cefalosporinas', 'cephalosporin', 'cephalosporins'],
    ingredients: [
      'cefalexina',
      'cephalexin',
      'cefazolina',
      'cefadroxilo',
      'cefalotina',
      'cefradina',
      'cefuroxima',
      'cefaclor',
      'cefoxitina',
      'cefprozilo',
      'ceftriaxona',
      'ceftriaxone',
      'cefotaxima',
      'ceftazidima',
      'cefixima',
      'cefepima',
      'cefepime',
      'ceftarolina',
      'cefoperazona',
      'cefpodoxima',
      'cefditoren',
      'ceftolozano'
    ]
  },
  {
    code: 'carbapenemicos',
    name: 'Carbapenémicos',
    parent: 'betalactamicos',
    synonyms: ['carbapenem', 'carbapenems', 'carbapenemico', 'carbapenemicos'],
    ingredients: ['meropenem', 'imipenem', 'ertapenem', 'doripenem']
  },
  // ── Otros antibióticos ──────────────────────────────────────────
  {
    code: 'sulfonamidas',
    name: 'Sulfonamidas antibacterianas',
    synonyms: ['sulfa', 'sulfas', 'sulfonamida', 'sulfonamidas', 'sulfamida', 'sulfamidas', 'sulfonamide', 'sulfonamides', 'sulfa drugs'],
    ingredients: [
      'sulfametoxazol',
      'sulfamethoxazole',
      'sulfadiazina',
      'sulfadiazina de plata',
      'sulfasalazina',
      'cotrimoxazol',
      'trimetoprim sulfametoxazol',
      'sulfacetamida'
    ]
  },
  {
    code: 'macrolidos',
    name: 'Macrólidos',
    synonyms: ['macrolido', 'macrolidos', 'macrolide', 'macrolides'],
    ingredients: ['azitromicina', 'azithromycin', 'claritromicina', 'eritromicina', 'roxitromicina']
  },
  {
    code: 'quinolonas',
    name: 'Quinolonas',
    synonyms: ['quinolona', 'quinolonas', 'fluoroquinolona', 'fluoroquinolonas', 'quinolone', 'quinolones'],
    ingredients: ['ciprofloxacina', 'ciprofloxacin', 'levofloxacina', 'moxifloxacina', 'norfloxacina', 'ofloxacina']
  },
  {
    code: 'tetraciclinas',
    name: 'Tetraciclinas',
    synonyms: ['tetraciclinas', 'tetracyclines'],
    ingredients: ['doxiciclina', 'minociclina', 'tetraciclina', 'tigeciclina']
  },
  {
    code: 'aminoglucosidos',
    name: 'Aminoglucósidos',
    synonyms: ['aminoglucosido', 'aminoglucosidos', 'aminoglicosidos', 'aminoglycosides'],
    ingredients: ['gentamicina', 'amikacina', 'tobramicina', 'estreptomicina', 'neomicina']
  },
  {
    code: 'glucopeptidos',
    name: 'Glucopéptidos',
    synonyms: ['glucopeptidos', 'glicopeptidos', 'glycopeptides'],
    ingredients: ['vancomicina', 'vancomycin', 'teicoplanina']
  },
  {
    code: 'lincosamidas',
    name: 'Lincosamidas',
    synonyms: ['lincosamidas'],
    ingredients: ['clindamicina', 'clindamycin', 'lincomicina']
  },
  // ── Analgésicos / antiinflamatorios ─────────────────────────────
  {
    code: 'aines',
    name: 'Antiinflamatorios no esteroideos (AINEs)',
    synonyms: ['aine', 'aines', 'antiinflamatorio no esteroideo', 'antiinflamatorios no esteroideos', 'nsaid', 'nsaids'],
    ingredients: []
  },
  {
    code: 'aines_no_selectivos',
    name: 'AINEs no selectivos',
    parent: 'aines',
    synonyms: [],
    ingredients: [
      'ibuprofeno',
      'ibuprofen',
      'naproxeno',
      'naproxen',
      'diclofenaco',
      'diclofenac',
      'ketorolaco',
      'ketorolac',
      'acido acetilsalicilico',
      'aspirina',
      'aspirin',
      'ketoprofeno',
      'dexketoprofeno',
      'indometacina',
      'piroxicam',
      'meloxicam',
      'nimesulida',
      'aceclofenaco',
      'acido mefenamico',
      'lornoxicam',
      'tenoxicam',
      'sulindaco'
    ]
  },
  {
    code: 'coxibs',
    name: 'Inhibidores selectivos de COX-2',
    parent: 'aines',
    synonyms: ['coxib', 'coxibs'],
    ingredients: ['celecoxib', 'etoricoxib', 'parecoxib']
  },
  {
    code: 'pirazolonas',
    name: 'Pirazolonas',
    parent: 'aines',
    synonyms: ['pirazolona', 'pirazolonas'],
    ingredients: ['metamizol', 'dipirona', 'propifenazona']
  },
  {
    code: 'opioides',
    name: 'Opioides',
    synonyms: ['opioide', 'opioides', 'opiaceo', 'opiaceos', 'opioid', 'opioids', 'opiates'],
    ingredients: [
      'morfina',
      'morphine',
      'codeina',
      'codeine',
      'tramadol',
      'oxicodona',
      'oxycodone',
      'hidromorfona',
      'hidrocodona',
      'fentanilo',
      'fentanyl',
      'meperidina',
      'petidina',
      'metadona',
      'buprenorfina',
      'tapentadol',
      'remifentanilo',
      'nalbufina'
    ]
  },
  // ── Otros grupos con reactividad cruzada clínicamente relevante ─
  {
    code: 'anticonvulsivantes_aromaticos',
    name: 'Anticonvulsivantes aromáticos',
    synonyms: ['anticonvulsivantes aromaticos', 'anticonvulsivante aromatico'],
    ingredients: ['carbamazepina', 'oxcarbazepina', 'fenitoina', 'fenobarbital', 'primidona', 'lamotrigina']
  },
  {
    code: 'anestesicos_locales_ester',
    name: 'Anestésicos locales tipo éster',
    synonyms: ['anestesicos locales tipo ester'],
    ingredients: ['benzocaina', 'procaina', 'tetracaina', 'cloroprocaina']
  },
  {
    code: 'anestesicos_locales_amida',
    name: 'Anestésicos locales tipo amida',
    synonyms: ['anestesicos locales tipo amida'],
    ingredients: ['lidocaina', 'lidocaine', 'bupivacaina', 'levobupivacaina', 'mepivacaina', 'ropivacaina', 'prilocaina']
  },
  {
    code: 'contrastes_yodados',
    name: 'Medios de contraste yodados',
    synonyms: ['medio de contraste', 'medios de contraste', 'contraste yodado', 'contrastes yodados', 'medio de contraste yodado'],
    ingredients: ['iohexol', 'iopamidol', 'ioversol', 'iodixanol', 'iopromida', 'diatrizoato', 'iomeprol']
  },
  {
    code: 'heparinas',
    name: 'Heparinas',
    synonyms: ['heparinas'],
    ingredients: ['heparina', 'heparin', 'enoxaparina', 'dalteparina', 'nadroparina', 'tinzaparina']
  },
  {
    code: 'ieca',
    name: 'Inhibidores de la ECA (IECA)',
    synonyms: ['ieca', 'iecas', 'inhibidores de la eca', 'ace inhibitors'],
    ingredients: ['enalapril', 'captopril', 'lisinopril', 'ramipril', 'perindopril', 'quinapril', 'benazepril']
  },
  {
    code: 'bloqueantes_neuromusculares',
    name: 'Bloqueantes neuromusculares',
    synonyms: ['relajantes musculares', 'bloqueantes neuromusculares', 'relajante neuromuscular'],
    ingredients: ['rocuronio', 'vecuronio', 'succinilcolina', 'suxametonio', 'atracurio', 'cisatracurio', 'pancuronio']
  }
]
