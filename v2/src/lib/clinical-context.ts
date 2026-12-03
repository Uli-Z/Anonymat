// Conservative exclusions for common clinical shorthand and explicitly labelled measurements.
// These only affect automatic candidates; explicit user classifications still win.
const abbreviations=new Set('CT MRT MRI RÖ CTG EKG ECG EEG EMG TTE TEE POCUS FAST BGA ABG VBG Hb Hkt pH HCT MCV MCH MCHC CRP PCT INR PTT aPTT HbA1c TSH fT3 fT4 GOT GPT AST ALT GGT LDH CK CK-MB BNP NT-proBNP GFR eGFR AKI ANV COPD ARDS NIV HFNC PEEP FiO2 SpO2 SaO2 PaO2 PaCO2 pCO2 pO2 RR MAP HF AF VHF ROSC CPR PCI PTCA CABG STEMI NSTEMI ICU ITS IMC ZVK PICC ECMO IABP DK PEG PEJ i.v. p.o.'.split(' ').map(s=>s.toUpperCase()));
export function isClinicalAbbreviation(value:string):boolean{
  // Preserve ordinary mixed-case names (e.g. Mai); match only conventional shorthand.
  return abbreviations.has(value.toUpperCase()) && (/^(?:Hb|Hkt|aPTT|eGFR|pH|i\.v\.|p\.o\.)$/u.test(value) || /[A-ZÄÖÜ].*[A-ZÄÖÜ]|\d/u.test(value));
}
// Exact words, not substrings: do not suppress a genuine name merely for
// containing a medical syllable or a street suffix.
const ordinaryClinicalWords=new Set('beatmungsentwöhnungsversuch beatmungsentwöhnung beatmungsversuch atemweg atemwege zugangsweg transportweg infusionsweg applikationsweg bewegung stuhlgang'.split(' '));
export const isClinicalOrdinaryWord=(value:string):boolean=>ordinaryClinicalWords.has(value.normalize('NFC').toLocaleLowerCase('de'));
const measurementLabel=/(?:^|[^\p{L}\p{N}])(?:Dosis|Dosierung|dose|Hb|Hämoglobin|Hkt|Hämatokrit|Leukozyten|Thrombozyten|CRP|PCT|Natrium|Kalium|Calcium|Magnesium|Phosphat|Na|K|Ca|Mg|Kreatinin|Creatinin|Harnstoff|Bilirubin|Laktat|Lactat|Glukose|Glucose|Blutzucker|BZ|INR|Quick|a?PTT|TSH|GOT|GPT|AST|ALT|GGT|LDH|CK|Troponin|BNP|NT-proBNP|eGFR|GFR|pH|pCO2|pO2|PaCO2|PaO2|SpO2|SaO2|FiO2|PEEP|Blutdruck|BD|RR|MAP|Puls|Herzfrequenz|Atemfrequenz|Temperatur|hemoglobin|haemoglobin|hematocrit|haematocrit|platelets|leukocytes|leucocytes|white blood cells|sodium|potassium|creatinine|urea|lactate|blood glucose|blood pressure|heart rate|respiratory rate|temperature|hémoglobine|plaquettes|leucocytes|créatinine|glycémie|pression artérielle|hemoglobina|plaquetas|leucocitos|sodio|potasio|creatinina|glucemia|presión arterial)\s*(?:[:=]\s*|(?:liegt bei|beträgt|von|bei|is|was|at|of|de)\s+)?$/iu;
const labUnit=/^[ \t]*(?:(?:[µμu]mol|mmol|mol|mg|g|[µμu]g|ng|pg|U|IU|IE|kU|mU|G|T)[ \t]*\/[ \t]*(?:[dDmMµμu]?[lL])|(?:mg|g|[µμu]g|ng|mmol|ml|mL|l|L|IE|IU)[ \t]*\/[ \t]*(?:kg|h|min|d)|mmHg|kPa|\/[µμu][lL]|°[CF])(?![\p{L}\p{N}])/u;
export function isClinicalMeasurement(source:string,start:number,end:number):boolean{
  const before=source.slice(Math.max(0,start-80),start);
  const after=source.slice(end,end+40);
  if(measurementLabel.test(before)||labUnit.test(after))return true;
  const trend=/\d+(?:[,.]\d+)?[ \t]*(?:→|->|auf|to|a)[ \t]*$/iu.exec(before);
  if(trend && measurementLabel.test(before.slice(0,trend.index)))return true;
  // Both components of a labelled blood pressure or lab ratio.
  const numerator=/\d+(?:[,.]\d+)?\s*\/\s*$/u.exec(before);
  if(numerator && measurementLabel.test(before.slice(0,numerator.index)))return true;
  // The numerator of an unlabelled blood pressure inherits the unit of the denominator.
  if(/^[ \t]*\/[ \t]*\d+(?:[,.]\d+)?[ \t]*(?:mmHg|kPa)(?![\p{L}\p{N}])/u.test(after))return true;
  return false;
}

// Protect a word only in an identifiable medical expression. Eponyms
// outside these contexts can still refer to real people or places.
const clinicalPhrases=/\b(?:Morbus[ \t]+Parkinson|Parkinson[- \t]+(?:Syndrom|Krankheit|disease)|Glasgow[- \t]+Coma[- \t]+Scale|Berlin[- \t]+(?:Definition|criteria|Kriterien)|Wells[- \t]+(?:Score|criteria|Kriterien)|Child[-‑– \t]+Pugh(?:[- \t]+(?:Score|Klasse))?|Ringer[- \t]+(?:Laktat|Lactat|Lactate|Lösung|solution)|Mayo[- \t]+(?:Score|Klassifikation)|Wells\s*:\s*\d+(?:[,.]\d+)?)/giu;
export function isClinicalTerm(source:string,start:number,end:number):boolean{
  const left=Math.max(0,start-48);
  for(const match of source.slice(left,end+48).matchAll(clinicalPhrases)){
    if(left+match.index<end && start<left+match.index+match[0].length)return true;
  }
  return false;
}
