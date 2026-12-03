<script lang="ts">
  import type { ChangeDesc } from '@codemirror/state';
  import { onMount, tick } from 'svelte';
  import { version as appVersion } from '../package.json';
  import { compareVersions, fetchRelease, isPrerelease, type ReleaseInfo } from './lib/release-check';
  import { readAIInstructions, writeAIInstructions } from './lib/preferences';
  import {resolveNumericDateOrder} from './lib/date-locale';
  import { buildAIInstructions, instructionModes, clipboardText } from './lib/ai-instructions';
  import { browserLanguages, loadLanguagePreference, resolveLanguage, saveLanguagePreference, translate, translateDiagnostic, type LanguagePreference } from './lib/ui-i18n';
  import MarkedEditor from './components/MarkedEditor.svelte';
  import { KIND_LABELS, sameTerm, overlaps as spansOverlap, type Finding, type Kind, type DetectionSettings, validSmallIntegerLimit } from './lib/detect-types';
  import type { ReviewedDocument, TermGroup } from './lib/session';
  import type { AnalysisMessage, AnalysisRequest, RestoreScreenRequest } from './lib/analysis-protocol';
  import ScanWorker from './workers/analysis.worker?worker&inline';
  import { remapFindings } from './lib/marks';
  import { splitForPreview, presentMarkers, type MaskedResult } from './lib/replace';
  import {chooseMarker,markerCollides,MARKER_PAIRS,type MarkerChoice,type MarkerStyle} from './lib/date-markers';
  import { restoreForReview } from './lib/restore-for-review';
  import { changeKey, mergeReviewChanges, remapCorrections, reviewParts, type RestorationCorrection, type ReviewChange } from './lib/restoration-review';
  import type { RestorationSpan } from './lib/restoration-spans';
  import { splitFullName } from './lib/overrides';
  import { normalizedKey, makeRule, loadLearnedRules, saveLearnedRules, deleteLearnedRule, clearLearnedRules, loadMemoryConsent, saveMemoryConsent, type LearnedRule } from './lib/learned-rules';
  import { replacementKey, validateCustomToken, type ReplacementRule } from './lib/replacement-strategies';
  import { supportsSynthetic } from './lib/synthetic';
  import { findingsWithinSelection, applyFindingsBatch } from './lib/selection-batch';
  import { randomDateOffset, parseDate, calendarDayDifference, type NumericDateOrder } from './lib/dates';
  import type { MappingEntry } from './lib/replace';
  import { parsePartialDate, partialOriginalIso, nearestPartialDateOffset, type ShiftedPartial } from './lib/partial-dates';

  let languagePreference = $state<LanguagePreference>(loadLanguagePreference());
  let language = $derived(resolveLanguage(languagePreference, browserLanguages()));
  let browserLanguage = $derived(resolveLanguage('auto', browserLanguages()));
  const t = (value:string):string => translate(language,value);
  function setLanguagePreference(value:LanguagePreference):void{
    languagePreference=value;
    saveLanguagePreference(value);
  }
  $effect(()=>{ document.documentElement.lang=language; });

  const kinds: Kind[] = ['PERSON', 'FIRST_NAME', 'LAST_NAME', 'EMAIL', 'PHONE', 'IBAN', 'DATE', 'TIME', 'ADDRESS', 'STREET', 'CITY', 'POSTAL_CODE', 'URL', 'IP', 'BIC', 'ID', 'LICENSE_PLATE', 'NUMBER', 'OTHER'];
  const quickKinds: Kind[] = ['PERSON', 'FIRST_NAME', 'LAST_NAME', 'DATE', 'CITY'];
  const extraKinds = kinds.filter(kind => kind !== 'OTHER' && !quickKinds.includes(kind));
  const detectionKinds = kinds.filter(kind => kind !== 'OTHER');

  let source = $state('');
  let editorGeneration = $state(0);
  let manual = $state<Finding[]>([]);
  let ignoredPlaces = $state<Finding[]>([]);
  let ignoredTerms = $state<string[]>([]);
  let replacementRules = $state<Record<string, ReplacementRule>>({});
  let dateShiftEnabled = $state(false);
  // The default is a preference; per-term choices stay with the current document.
  let replacementDefault = $state<'token'|'synthetic'>('token');
  function newSyntheticSeed():number{
    const value=new Uint32Array(1);
    crypto.getRandomValues(value);
    return value[0];
  }
  let syntheticSeed = $state(newSyntheticSeed());
  let dateOffsetMode = $state<'random'|'manual'>('random');
  const FIRST_RUN_ACK_KEY = 'anonymat-first-run-ack-v2';
  let firstRunDialog: HTMLDialogElement | undefined;
  let firstRunLanguageMenu: HTMLDetailsElement | undefined;
  function chooseFirstRunLanguage(value:LanguagePreference):void{
    setLanguagePreference(value);
    if(firstRunLanguageMenu)firstRunLanguageMenu.open=false;
  }
  let firstRunConfirmed = $state(false);
  function acknowledgeFirstRun():void{
    if(!firstRunConfirmed)return;
    try{localStorage.setItem(FIRST_RUN_ACK_KEY,'accepted');}
    catch{ /* Storage may be disabled; acknowledge for this session only. */ }
    firstRunDialog?.close();
  }
  let settingsDialog: HTMLDialogElement | undefined;
  let faqDialog: HTMLDialogElement | undefined;
  let aboutDialog: HTMLDialogElement | undefined;
  let resetDialog: HTMLDialogElement | undefined;
  function requestReset():void{
    if(!source && !reply && !exportSnapshot)return;
    quickAction=null;menu=null;
    resetDialog?.showModal();
    resetDialog?.querySelector<HTMLButtonElement>('.reset-cancel-button')?.focus();
  }
  function confirmReset():void{
    resetDialog?.close();
    resetAll();
  }
  // Download the original static HTML, never serialize the live DOM or current document.
  const downloadUrl = new URL(window.location.href);
  downloadUrl.search = '';
  downloadUrl.hash = '';
  const downloadName = `anonymat-${appVersion}.html`;
  const repositoryUrl = 'https://github.com/Uli-Z/Anonymat';
  let includePrereleases=$state(isPrerelease(appVersion));
  let releaseStatus=$state<'idle'|'loading'|'ready'|'error'>('idle');
  let availableRelease=$state<ReleaseInfo|null>(null);
  function openAbout():void{quickAction=null;menu=null;aboutDialog?.showModal();}
  async function checkForRelease():Promise<void>{
    if(releaseStatus==='loading')return;
    releaseStatus='loading';
    availableRelease=null;
    try{
      availableRelease=await fetchRelease(includePrereleases);
      releaseStatus='ready';
    }catch{releaseStatus='error';}
  }
  let reviewDialog: HTMLDialogElement | undefined;
  let consentState = $state<'unknown'|'on'|'off'>('unknown');
  let learnedRules = $state<LearnedRule[]>([]);
  // Only rules explicitly selected for durable storage may enter this short-lived queue.
  let pendingLearning:LearnedRule[]=[];
  let copyWarningDialog: HTMLDialogElement | undefined;
  let copyWarningAcceptedJob = -1;
  let learningBusy = $state(false);
  let memoryLoadState=$state<'idle'|'loading'|'ready'|'error'>('idle');
  let memoryLoadGeneration=0;
  let memoryStartupReady=$state(false);
  let memoryReady = $derived(memoryStartupReady && (consentState!=='on' || memoryLoadState!=='loading'));
  let rememberSelection=$state(false);
  let persistenceStatus=$state<'unknown'|'granted'|'not-granted'|'unavailable'>('unknown');
  function chooseRememberSelection(value:boolean):void{
    rememberSelection=value;
    try{localStorage.setItem('anonymat-remember-selection-v1',value?'yes':'no');}catch{/* session only */}
  }
  async function requestPersistentStorage():Promise<void>{
    try{
      if(!navigator.storage?.persist){persistenceStatus='unavailable';return;}
      persistenceStatus=await navigator.storage.persist()?'granted':'not-granted';
    }catch{persistenceStatus='unavailable';}
  }
  let markedEditor = $state<MarkedEditor | undefined>(undefined);
  let findingsDialog: HTMLDialogElement | undefined;
  let resultVisible = $state(false);
  let workflowStep = $state<1|2|3>(1);
  async function goToStep(step:1|2|3):Promise<void>{
    if(step!==1 && !resultVisible)return;
    menu=null;
    quickAction=null;
    workflowStep=step;
    await tick();
    // Focus the new heading without causing browser/document scrolling.
    document.getElementById('workflow-heading-'+step)?.focus({preventScroll:true});
  }
  // General numbers are opt-in: clinical and ordinary numerical content should stay intact by default.
  let enabledKinds = $state<DetectionSettings>({NUMBER:false});
  let analysisVersion = $state(0);
  let isAnalyzing = $state(false);
  // isAnalyzing also guards stale results during the debounce; only running scans show progress.
  let scanRunning = $state(false);
  const ANALYSIS_DEBOUNCE_MS = 500;
  const PROGRESS_REVEAL_MS = 180;
  let progressVisible = $state(false);
  let analysisProgress = $state(0);
  let analysisStatus = $state('');
  let analysisError = $state('');
  let lastScanMs = $state<number|null>(null);
  let lexiconCounts = $state<{cities:number;cityHomonyms:number;first:number;last:number;streets:number}|null>(null);
  let scanner:Worker|null = null;
  let workerBusy = false;
  let debounceTimer: number | undefined;
  let progressTimer: number | undefined;
  function hideAnalysisProgress():void{
    window.clearTimeout(progressTimer);
    scanRunning=false;
    progressVisible=false;
  }
  let latestJob = 0;
  let dateOffset = $state(randomDateOffset());
  let numericOrder = $state<NumericDateOrder>('locale');
  // One persistent preference, applied independently to each text's language.
  function changeNumericOrder(value:string):void{
    numericOrder=value==='locale-us'?'locale-us':'locale';
    try{localStorage.setItem('anonymat-english-date-order-v1',numericOrder);}catch{/* Session preference remains usable. */}
  }
  // Session-only inverse data. Each reply stays associated with the export
  // used when it was pasted, even when the draft is edited or exported again.
  interface ExportSnapshot {
    mapping:MappingEntry[];
    shiftedDates:string[];
    partialDates:ShiftedPartial[];
    offset:number;
    original:string;
    markerStyle:MarkerStyle;
    numericOrder:NumericDateOrder;
  }
  let exportSnapshot=$state.raw<ExportSnapshot|null>(null);
  let replySnapshot=$state.raw<ExportSnapshot|null>(null);
  let markerChoice=$state<MarkerChoice>('auto');
  let markerStyle=$derived(chooseMarker(source,markerChoice));
  const markerLabels:Record<MarkerStyle,string>={
    square:'Eckige Klammern',
    doubleSquare:'Doppelte eckige Klammern',
    curly:'Geschweifte Klammern',
    doubleCurly:'Doppelte geschweifte Klammern',
    unicode:'Mathematische Klammern',
    angle:'Spitze Klammern',
    none:'Ohne Klammern'
  };
  let editingReplacement = $state<string | null>(null);
  let replacementDraft = $state('');
  let replacementError = $state('');
  let selectedRange = $state({ from: 0, to: 0 });
  let quickAction = $state<{x: number; y: number} | null>(null);
  let selectionReplacementMode = $state<'default'|'token'|'synthetic'>('default');
  let bulkDeselectedIds = $state<string[]>([]);
  let reply = $state('');
  function loadAIInstructionsPreference():boolean{
    try{return localStorage.getItem('anonymat-ai-instructions-v1')==='yes';}
    catch{return false;}
  }
  let includeAIInstructions = $state(loadAIInstructionsPreference());
  let aiPreferenceReady=$state(false);
  let aiPreferenceSaving=$state(false);
  let aiPreferenceStorageError=$state(false);
  async function initializeAIInstructions():Promise<void>{
    try{
      const value=await readAIInstructions();
      if(value!==null)includeAIInstructions=value;
      else if(includeAIInstructions)await writeAIInstructions(true);
    }catch{/* Legacy localStorage fallback or default off. */}
    finally{aiPreferenceReady=true;}
  }
  async function changeAIInstructions(value:boolean):Promise<void>{
    if(!aiPreferenceReady||aiPreferenceSaving)return;
    includeAIInstructions=value;
    aiPreferenceSaving=true;
    aiPreferenceStorageError=false;
    try{localStorage.setItem('anonymat-ai-instructions-v1',value?'yes':'no');}catch{/* IndexedDB is authoritative */}
    try{await writeAIInstructions(value);}
    catch{aiPreferenceStorageError=true;}
    finally{aiPreferenceSaving=false;}
  }
  let notice = $state('');
  let maskedCopyFeedback = $state<'idle'|'success'|'error'>('idle');
  let maskedCopyTimer: number | undefined;
  function clearMaskedCopyFeedback():void {
    window.clearTimeout(maskedCopyTimer);
    maskedCopyFeedback='idle';
  }
  let menu = $state<{ id: string; x: number; y: number } | null>(null);
  let manualCounter = 0;
  let exclusionCounter = 0;

  let reviewed = $state<ReviewedDocument>({findings:[],active:[],pending:[],groups:[]});
  let prepared = $state<MaskedResult>({text:'',mapping:[],dates:[],partialDates:[],warnings:[],reviewSpans:[],replacementSpans:[]});
  let findings = $derived(isAnalyzing?[]:reviewed.findings);
  let active = $derived(isAnalyzing?[]:reviewed.active);
  let pending = $derived(isAnalyzing?[]:reviewed.pending);
  let groups = $derived(isAnalyzing?[]:reviewed.groups);
  let activeIds = $derived(new Set(active.map(hit=>hit.id)));
  let pendingIds = $derived(new Set(pending.map(hit=>hit.id)));
  // Only two visual states: active pseudonymization or an unconfirmed proposal.
  // Ignored findings remain manageable in the list, but are not decorated.
  let editorMarks = $derived(findings.filter(hit=>activeIds.has(hit.id)||pendingIds.has(hit.id)).map(hit => {
    const review=pendingIds.has(hit.id);
    const origin=hit.origin==='learned'?t("aus dem lokalen Gedächtnis"):
      hit.origin==='manual'?t("manuell bestätigt"):t("durch Mustererkennung");
    return {
      id:hit.id,start:hit.start,end:hit.end,review,
      ignored:false,manual:hit.origin==='manual',
      tooltip:(review?t("Vorschlag – noch nicht pseudonymisiert"):t("Wird pseudonymisiert"))
        +' · '+t(KIND_LABELS[hit.kind])+' · '+origin+t('. Klicken oder antippen zum Bearbeiten.')
    };
  }));
  let selectionHits = $derived(findingsWithinSelection(findings,selectedRange.from,selectedRange.to));
  let bulkChosenHits = $derived(selectionHits.filter(hit => !bulkDeselectedIds.includes(hit.id)));
  let pendingGroupKeys = $derived(new Set(pending.map(hit=>hit.kind+':'+normalizedKey(hit.text))));
  let pendingGroups = $derived(groups.filter(group=>pendingGroupKeys.has(group.key)));

  function mergeRemembered(existing:readonly LearnedRule[], incoming:readonly LearnedRule[]):LearnedRule[]{
    const map=new Map(existing.map(rule=>[rule.key,rule]));
    for(const rule of incoming)map.set(rule.key,rule);
    return [...map.values()].sort((a,b)=>a.term.localeCompare(b.term,'de'));
  }
  function memoryFailure():void{
    notice=t("Der lokale Regelspeicher ist nicht verfügbar. Die Markierungen gelten weiterhin für diesen Text.");
  }
  // Optional browser Storage API must never interrupt loading existing rules.
  async function checkPersistentStorage():Promise<void>{
    try{
      persistenceStatus=navigator.storage?.persisted
        ? (await navigator.storage.persisted()?'granted':'not-granted'):'unavailable';
    }catch{persistenceStatus='unavailable';}
  }
  async function reloadLearnedRules():Promise<void>{
    if(consentState!=='on'||memoryLoadState==='loading')return;
    const generation=++memoryLoadGeneration;
    memoryLoadState='loading';
    try{
      const rules=await loadLearnedRules();
      if(generation!==memoryLoadGeneration||consentState!=='on')return;
      learnedRules=mergeRemembered(rules,learnedRules);
      memoryLoadState='ready';
    }catch{
      if(generation!==memoryLoadGeneration)return;
      // Do not revoke consent or silently pretend an inaccessible store is empty.
      memoryLoadState='error';
      memoryFailure();
    }
  }
  function openSettings():void{
    if(consentState==='on'&&memoryLoadState!=='ready')void reloadLearnedRules();
    settingsDialog?.showModal();
  }
  async function enableMemory(enabled:boolean):Promise<void>{
    if(learningBusy || !memoryStartupReady)return;
    if(!enabled){
      learningBusy=true;
      ++memoryLoadGeneration;
      memoryLoadState='idle';
      learnedRules=[];
      pendingLearning=[];
      chooseRememberSelection(false);
      consentState='off';
      try{localStorage.setItem('anonymat-learning-consent-v1','off');}catch{memoryFailure();}
      try{await saveMemoryConsent('off');}catch{memoryFailure();}
      finally{learningBusy=false;}
      return;
    }
    learningBusy=true;
    ++memoryLoadGeneration;
    memoryLoadState='loading';
    try{
      const saved=await loadLearnedRules();
      const queued=pendingLearning;
      pendingLearning=[];
      // Commit consent and the first expressly selected terms atomically.
      await saveMemoryConsent('on',queued);
      learnedRules=mergeRemembered(saved,queued);
      consentState='on';
      try{localStorage.setItem('anonymat-learning-consent-v1','on');}catch{/* IndexedDB is authoritative */}
      // Further explicit marks made while the first write was in progress.
      while(pendingLearning.length){
        const batch=pendingLearning;
        pendingLearning=[];
        await saveLearnedRules(batch);
        learnedRules=mergeRemembered(learnedRules,batch);
      }
      memoryLoadState='ready';
    }catch{
      pendingLearning=[];
      memoryLoadState='error';
      chooseRememberSelection(false);
      memoryFailure();
    }
    finally{learningBusy=false;}
  }
  onMount(()=>{
    void initializeAIInstructions();
    let pref:'unknown'|'on'|'off'='unknown';
    try{
      const value=localStorage.getItem('anonymat-learning-consent-v1');
      if(value==='on'||value==='off')pref=value;
      const remember=localStorage.getItem('anonymat-remember-selection-v1');
      rememberSelection=remember==='yes';
      const replacementPreference=localStorage.getItem('anonymat-replacement-default-v1');
      if(replacementPreference==='token'||replacementPreference==='synthetic')
        replacementDefault=replacementPreference;
      numericOrder=localStorage.getItem('anonymat-english-date-order-v1')==='locale-us'?'locale-us':'locale';
      const detectionPreference=localStorage.getItem('anonymat-detection-v1');
      if(detectionPreference){
        const saved:unknown=JSON.parse(detectionPreference);
        if(saved && typeof saved==='object' && !Array.isArray(saved)){
          const next:DetectionSettings={NUMBER:false,smallIntegerLimit:validSmallIntegerLimit((saved as Record<string,unknown>).smallIntegerLimit)};
          for(const kind of kinds){
            const value=(saved as Record<string,unknown>)[kind];
            if(typeof value==='boolean')next[kind]=value;
          }
          enabledKinds=next;
        }
      }
    }catch{ /* Private browsing can restrict site storage. */ }
    // The durable consent record and its rules share an IndexedDB origin.
    // Migrate explicit legacy consent only; unknown is never permission.
    void (async()=>{
      try{
        const stored=await loadMemoryConsent();
        const effective=pref==='off'?'off':(stored??pref);
        if(effective!=='unknown'&&effective!==stored)await saveMemoryConsent(effective);
        consentState=effective;
        if(effective==='on')await reloadLearnedRules();
      }catch{consentState='unknown';memoryFailure();}
      finally{
        // Never treat a stale checkbox preference as fresh consent.
        if(consentState!=='on')chooseRememberSelection(false);
        memoryStartupReady=true;
      }
    })();
    void checkPersistentStorage();
    let firstRunAccepted=false;
    try{firstRunAccepted=localStorage.getItem(FIRST_RUN_ACK_KEY)==='accepted';}
    catch{ /* A blocked store means the warning will reappear on reload. */ }
    if(!firstRunAccepted)firstRunDialog?.showModal();
    return ()=>{
      ++memoryLoadGeneration;
      window.clearTimeout(maskedCopyTimer);
    };
  });
  function changeReplacementDefault(value:'token'|'synthetic'):void{
    replacementDefault=value;
    try{localStorage.setItem('anonymat-replacement-default-v1',value);}catch{
      // A browser without storage can still use this preference for this session.
    }
  }
  function changeDetectionKind(kind:Kind,checked:boolean):void{
    enabledKinds={...enabledKinds,[kind]:checked};
    try{localStorage.setItem('anonymat-detection-v1',JSON.stringify(enabledKinds));}catch{
      // The current tab still works when browser storage is unavailable.
    }
  }
  function changeSmallIntegerLimit(value:number):void{
    enabledKinds={...enabledKinds,smallIntegerLimit:validSmallIntegerLimit(value)};
    try{localStorage.setItem('anonymat-detection-v1',JSON.stringify(enabledKinds));}catch{/* Session only */}
    menu=null;
  }
  function recordLearning(term:string,kind:Kind,remember=rememberSelection):void{
    if(!remember||!memoryStartupReady)return;
    const rule=makeRule(term,kind);
    if(!rule)return;
    if(consentState==='on'&&!learningBusy){
      // Only show a rule as permanently stored after the transaction commits.
      void saveLearnedRules([rule]).then(()=>{
        if(consentState==='on')learnedRules=mergeRemembered(learnedRules,[rule]);
      }).catch(()=>{chooseRememberSelection(false);memoryFailure();});
    }else{
      pendingLearning=mergeRemembered(pendingLearning,[rule]);
      // A checked option or the direct save action supplies consent.
      // No modal, no automatic learning from unconfirmed findings.
      if(!learningBusy)void enableMemory(true);
    }
  }
  function updateLearned(rule:LearnedRule,patch:Pick<LearnedRule,'kind'>):void{
    const updated={...rule,...patch,updatedAt:Date.now()};
    void saveLearnedRules([updated]).then(()=>{
      if(consentState==='on')learnedRules=mergeRemembered(learnedRules,[updated]);
    }).catch(memoryFailure);
  }
  async function forgetLearned(key:string):Promise<void>{
    if(!learnedRules.some(rule=>rule.key===key))return;
    try{
      // Wait for a committed delete before changing the displayed rule list.
      await deleteLearnedRule(key);
      learnedRules=learnedRules.filter(rule=>rule.key!==key);
      menu=null;
      notice=t("Regel aus dem lokalen Gedächtnis gelöscht. Markierungen im aktuellen Text können durch andere Regeln bestehen bleiben.");
    }catch{memoryFailure();}
  }
  async function clearMemory():Promise<void>{
    if(learningBusy||!window.confirm(t("Alle dauerhaft gelernten Begriffe aus diesem Browser löschen?")))return;
    try{await clearLearnedRules();learnedRules=[];pendingLearning=[];}catch{memoryFailure();}
  }
  function acceptAllSuggestions(kind?:Kind):void{
    reviewDialog?.close();
    menu=null;
    quickAction=null;
    const candidates:Finding[]=[];
    const terms=new Set<string>();
    for(const group of pendingGroups){
      if(kind && group.kind!==kind)continue;
      const hit=pending.find(item=>item.kind===group.kind && sameTerm(item.text,group.text));
      if(!hit)continue;
      candidates.push({
        id:'manual-'+(++manualCounter),kind:hit.kind,text:hit.text,
        start:hit.start,end:hit.end,origin:'manual'
      });
      terms.add(normalizedKey(hit.text));
    }
    if(!candidates.length)return;
    manual=[...manual.filter(hit=>!candidates.some(candidate=>spansOverlap(candidate,hit))),...candidates];
    ignoredTerms=ignoredTerms.filter(term=>!terms.has(normalizedKey(term)));
    for(const hit of candidates)recordLearning(hit.text,hit.kind);
    notice=candidates.length+' '+t(candidates.length===1?'Vorschlag übernommen. Bitte den pseudonymisierten Text prüfen.':'Vorschläge übernommen. Bitte den pseudonymisierten Text prüfen.');
  }
  function reviewIndividually():void{
    reviewDialog?.close();
    findingsDialog?.showModal();
  }

  function ensureScanner():void{
    if(scanner)return;
    scanner=new ScanWorker();
    scanner.onmessage=(event:MessageEvent<AnalysisMessage>)=>{
      const data=event.data;
      if(data.type==='ready'){
        lexiconCounts=data.counts;
        return;
      }
      if(data.id!==latestJob)return; // Never display outdated results.
      if(data.type==='stage'){
        analysisProgress=data.completed;
        analysisStatus=data.stage==='detect'?t("Personen, Orte und Kennnummern erkennen"):t("Treffer prüfen und Platzhalter vorbereiten");
      }else if(data.type==='result'){
        reviewed=data.reviewed;
        prepared=data.prepared;
        lastScanMs=data.elapsedMs;
        isAnalyzing=false;
        hideAnalysisProgress();
        analysisError='';
        analysisProgress=100;
        analysisStatus=t("Analyse abgeschlossen");
        workerBusy=false;
      }else if(data.type==='error'){
        analysisError=t("Die Analyse ist fehlgeschlagen: ")+data.message;
        analysisStatus=t("Analyse fehlgeschlagen");
        isAnalyzing=false;
        hideAnalysisProgress();
        workerBusy=false;
      }
    };
    scanner.onerror=()=>{
      analysisError=t("Die Hintergrundanalyse ist fehlgeschlagen. Bitte erneut starten.");
      analysisStatus=t("Analyse fehlgeschlagen");
      isAnalyzing=false;
      hideAnalysisProgress();
      workerBusy=false;
      scanner?.terminate();
      scanner=null;
    };
  }

  // Debounced worker jobs: a new edit invalidates the previous result immediately.
  // Terminate a worker with a long stale job instead of queueing unbounded scans.
  $effect(()=>{
    const request:AnalysisRequest={
      type:'analyze',id:++latestJob,text:source,
      manual:$state.snapshot(manual),learned:consentState==='on'?$state.snapshot(learnedRules):[],ignoredPlaces:$state.snapshot(ignoredPlaces),
      ignoredTerms:$state.snapshot(ignoredTerms),numericOrder,
      cityLexiconEnabled:enabledKinds.CITY!==false,enabledKinds:$state.snapshot(enabledKinds),
      rules:$state.snapshot(replacementRules),
      dateOptions:{dateShiftEnabled,markShiftedDates:true,offsetDays:dateOffset,numericOrder,defaultReplacementMode:replacementDefault,syntheticSeed}
    };
    void analysisVersion;
    const ready=memoryReady;
    window.clearTimeout(debounceTimer);
    hideAnalysisProgress();
    // Terminate obsolete in-flight scans immediately. Their output must never be shown.
    if(workerBusy){scanner?.terminate();scanner=null;workerBusy=false;}
    clearMaskedCopyFeedback();
    // Never reveal an earlier preview after source, rules or settings have changed.
    resultVisible=false;
    if(!source.trim()){
      reviewed={findings:[],active:[],pending:[],groups:[]};
      prepared={text:'',mapping:[],dates:[],partialDates:[],warnings:[],reviewSpans:[],replacementSpans:[]};
      isAnalyzing=false;
      hideAnalysisProgress();
      analysisProgress=0;
      analysisStatus='';
      analysisError='';
      lastScanMs=null;
      return;
    }
    isAnalyzing=true;
    analysisProgress=5;
    analysisError='';
    analysisStatus=t("Analyse wird vorbereitet");
    if(!ready)return;
    debounceTimer=window.setTimeout(()=>{
      if(request.id!==latestJob)return;
      scanRunning=true;
      progressTimer=window.setTimeout(()=>{
        if(request.id===latestJob && scanRunning)progressVisible=true;
      },PROGRESS_REVEAL_MS);
      try{
        ensureScanner();
        workerBusy=true;
        scanner!.postMessage(request);
      }catch{
        analysisError=t("Hintergrundanalyse nicht verfügbar. Es wurde kein Text freigegeben.");
        analysisStatus=t("Analyse fehlgeschlagen");
        isAnalyzing=false;
        hideAnalysisProgress();
        workerBusy=false;
      }
    },ANALYSIS_DEBOUNCE_MS);
    return ()=>{window.clearTimeout(debounceTimer);window.clearTimeout(progressTimer);};
  });

  function openResult():void{
    if(isAnalyzing || analysisError || !source.trim())return;
    resultVisible=true;
    void goToStep(2);
  }

  function cancelAnalysis():void{
    latestJob++;
    window.clearTimeout(debounceTimer);
    hideAnalysisProgress();
    scanner?.terminate();
    scanner=null;
    workerBusy=false;
    isAnalyzing=false;
    analysisProgress=0;
    analysisStatus=t("Abgebrochen");
    analysisError=t("Analyse abgebrochen. Zum Schutz deiner Daten ist die Ausgabe gesperrt, bis neu analysiert wurde.");
  }
  function retryAnalysis():void{
    analysisVersion++;
  }
  let hasDateOverride = $derived(Object.values(replacementRules).some(rule=>rule.mode==='shift-date'));
  let presented=$derived(presentMarkers(prepared,markerStyle,source));
  let preview = $derived(splitForPreview(presented.text,presented.reviewSpans,presented.replacementSpans));
  let activeSnapshot=$derived(replySnapshot??exportSnapshot);
  let replyMapping=$derived(activeSnapshot?.mapping ?? presented.mapping);
  let restored = $derived(restoreForReview(
    reply,replyMapping,
    activeSnapshot?.shiftedDates ?? prepared.dates.map(date=>date.shiftedIso),
    activeSnapshot?.partialDates ?? prepared.partialDates,
    activeSnapshot?.offset ?? dateOffset,activeSnapshot?.numericOrder??numericOrder,true,activeSnapshot?.markerStyle??markerStyle,activeSnapshot?.original??source
  ));
  let restoreReviewSpans=$state<RestorationSpan[]>([]);
  let screenedResult=$state.raw<typeof restored|null>(null);
  let restoreReviewStatus=$state<'idle'|'checking'|'done'|'error'>('idle');
  let corrections=$state<RestorationCorrection[]>([]);
  let markedReply=$state(false);
  let correctionNotice=$state(false);
  let correctionDialog:HTMLDialogElement;
  let selectedChange=$state<ReviewChange|null>(null);
  let correctionDraft=$state('');
  let reviewChanges=$derived(mergeReviewChanges(reply,restored.changes,screenedResult===restored?restoreReviewSpans:[],corrections));
  let restoreParts=$derived(reviewParts(reply,reviewChanges));
  let correctedText=$derived(restoreParts.map(part=>part.output).join(''));
  const restoreLabels={
    restored:'Wiederhergestellt',
    derived:'Abgeleitet',
    review:'Zu prüfen',
    manual:'Manuell bearbeitet'
  };

  let replySelection:{start:number;end:number}|undefined;
  function rememberReplySelection(event:InputEvent & {currentTarget:HTMLTextAreaElement}):void{
    const {selectionStart:start,selectionEnd:end}=event.currentTarget;
    replySelection=start!==end||event.inputType.startsWith('insert')?{start,end}:undefined;
  }
  function updateReply(next:string):void{
    if(!next.trim())replySnapshot=null;
    else if(!reply.trim())replySnapshot=exportSnapshot??captureExport();
    const carried=remapCorrections(reply,next,corrections,replySelection);
    replySelection=undefined;
    if(!next.trim())correctionNotice=false;
    else if(carried.length!==corrections.length)correctionNotice=true;
    corrections=carried;
    reply=next;
  }

  async function editRestoration(change:ReviewChange):Promise<void>{
    selectedChange=change;
    correctionDraft=change.value;
    await tick();
    if(!correctionDialog.open)correctionDialog.showModal();
  }

  function applyRestoration(value?:string):void{
    const change=selectedChange;
    if(!change)return;
    const kept=corrections.filter(item=>changeKey(item)!==changeKey(change));
    corrections=value===undefined?kept:[...kept,{start:change.start,end:change.end,value}];
    correctionDialog.close();
  }
  let restoreReviewJob=0;
  // A separate short-lived worker keeps a large response from delaying source edits.
  // Cleanup invalidates old results and terminates the worker on edits/reset.
  $effect(()=>{
    const request:RestoreScreenRequest={
      type:'screen-restoration',id:++restoreReviewJob,text:restored.text,
      restored:$state.snapshot(restored.restoredSpans),issues:$state.snapshot(restored.issueSpans),
      numericOrder:activeSnapshot?.numericOrder??numericOrder,enabledKinds:$state.snapshot(enabledKinds),
      original:activeSnapshot?.original??source,markerStyle:activeSnapshot?.markerStyle??markerStyle,
      learned:consentState==='on'?$state.snapshot(learnedRules):[]
    };
    screenedResult=restored;
    restoreReviewSpans=request.issues;
    if(!request.text.trim()){restoreReviewStatus='idle';return;}
    restoreReviewStatus='checking';
    let worker:Worker|undefined;
    let cancelled=false;
    const timer=window.setTimeout(()=>{
      try{
        worker=new ScanWorker();
        worker.onmessage=(event:MessageEvent<AnalysisMessage>)=>{
          const message=event.data;
          if(cancelled || message.type==='ready' || message.id!==request.id)return;
          if(message.type==='screen-result'){
            restoreReviewSpans=message.spans;
            restoreReviewStatus='done';
            worker?.terminate();
          }else if(message.type==='error'){
            restoreReviewStatus='error';
            worker?.terminate();
          }
        };
        worker.onerror=()=>{if(!cancelled)restoreReviewStatus='error';worker?.terminate();};
        worker.postMessage(request);
      }catch{restoreReviewStatus='error';worker?.terminate();}
    },500);
    return ()=>{cancelled=true;window.clearTimeout(timer);worker?.terminate();};
  });
  let selectedHit = $derived(findings.find(hit => hit.id === menu?.id));
  let learnedByKey = $derived(new Map(learnedRules.map(rule=>[rule.key,rule])));
  let selectedLearnedRule = $derived(selectedHit
    ? learnedByKey.get(selectedHit.learnedRuleKey ?? normalizedKey(selectedHit.text))
    : undefined);
  // A group can still be listed after all its occurrences were excluded in
  // this document. Keep the persistent deletion action accessible there.
  let learnedRuleByGroup = $derived(new Map(findings
    .filter(hit=>hit.learnedRuleKey)
    .map(hit=>[hit.kind+':'+normalizedKey(hit.text),hit.learnedRuleKey!])));
  function learnedKeyForGroup(group:TermGroup):string|null{
    const key=learnedRuleByGroup.get(group.key) ?? normalizedKey(group.text);
    return learnedByKey.has(key)?key:null;
  }

  function isActive(hit: Finding): boolean {
    return active.some(item => item.id === hit.id);
  }

  function onSourceChange(next: string, changes: ChangeDesc): void {
    manual = remapFindings(manual, changes, next, 'manual');
    ignoredPlaces = remapFindings(ignoredPlaces, changes, next, 'exact');
    source = next;
    resultVisible = false;
    workflowStep = 1;
    menu = null;
    quickAction = null;
    selectionReplacementMode = 'default';
    bulkDeselectedIds = [];
    notice = '';
  }

  function popoverPosition(anchor: {left:number;top:number;bottom:number}, width:number, height:number): {x:number;y:number} {
    const popupWidth = Math.min(width, window.innerWidth - 24);
    const popupHeight = Math.min(height, window.innerHeight - 24);
    const x = Math.max(12, Math.min(anchor.left, window.innerWidth - popupWidth - 12));
    const below = anchor.bottom + 8;
    const above = anchor.top - popupHeight - 8;
    const y = below + popupHeight <= window.innerHeight - 12 ? below
      : above >= 12 ? above
      : Math.max(12, Math.min(below, window.innerHeight - popupHeight - 12));
    return {x,y};
  }

  function onSelect(from: number, to: number, position?: {x: number; y: number; top: number}): void {
    if(from!==selectedRange.from || to!==selectedRange.to)bulkDeselectedIds=[];
    selectedRange = {from, to};
    const bulk = findingsWithinSelection(findings,from,to).length>=1;
    quickAction = to > from && position
      ? popoverPosition({left:position.x, top:position.top, bottom:position.y}, bulk?392:322, bulk?440:250)
      : null;
  }

  function onEditorViewportChange(): void {
    if (quickAction) {
      const anchor = markedEditor?.selectionAnchor();
      quickAction = anchor
        ? popoverPosition({left:anchor.x, top:anchor.top, bottom:anchor.y}, selectionHits.length>=1?392:322, selectionHits.length>=1?440:250)
        : null;
    }
    if (menu) {
      const anchor = markedEditor?.hitAnchor(menu.id);
      menu = anchor ? {id:menu.id, ...popoverPosition(anchor, 320, 420)} : null;
    }
  }

  /** A single click converts the actual current editor selection into a learned rule. */
  function setManualMark(start: number, end: number, kind: Kind, remember=rememberSelection): void {
    while (start < end && /\s/.test(source[start])) start++;
    while (end > start && /\s/.test(source[end - 1])) end--;
    if (start === end) {
      notice = t("Bitte zuerst einen Textbereich markieren.");
      return;
    }
    manualCounter++;
    const added: Finding = {
      id: 'manual-' + manualCounter,
      origin: 'manual',
      kind, text: source.slice(start, end), start, end
    };
    manual = [...manual.filter(hit => !spansOverlap(hit, added)), added];
    recordLearning(added.text,kind,remember);
    ignoredPlaces = ignoredPlaces.filter(hit => !spansOverlap(hit, added));
    ignoredTerms = ignoredTerms.filter(term => !sameTerm(term, added.text));
    menu = null;
    quickAction = null;
    selectedRange = {from: 0, to: 0};
    notice = t(rememberSelection?"Auswahl wird pseudonymisiert. Bei aktiviertem Gedächtnis gilt die Regel auch für spätere Texte.":"Auswahl wird nur für diesen Text pseudonymisiert.");
  }

  function addManual(kind: Kind): void {
    const {from,to}=selectedRange;
    const term=source.slice(from,to).trim();
    const mode=selectionReplacementMode;
    setManualMark(from,to,kind);
    if(term && mode!=='default'){
      if(mode==='token' || supportsSynthetic(kind))setRuleMode(kind,term,mode);
      else notice=t("Für diese Kategorie ist nur ein Platzhalter möglich.");
    }
    selectionReplacementMode='default';
  }

  /** Bulk actions target only individually listed, fully contained findings. */
  function applyBulkSelection(action:'mask'|'exclude'):void{
    if(!bulkChosenHits.length)return;
    const changedCount=bulkChosenHits.length;
    const changed=applyFindingsBatch(bulkChosenHits,action,selectionReplacementMode,{
      manual,ignoredPlaces,ignoredTerms,replacementRules,manualCounter,exclusionCounter
    });
    manual=changed.manual;
    ignoredPlaces=changed.ignoredPlaces;
    ignoredTerms=changed.ignoredTerms;
    replacementRules=changed.replacementRules;
    manualCounter=changed.manualCounter;
    exclusionCounter=changed.exclusionCounter;
    quickAction=null;
    selectedRange={from:0,to:0};
    bulkDeselectedIds=[];
    selectionReplacementMode='default';
    for(const hit of changed.learned)recordLearning(hit.text,hit.kind);
    notice=changedCount+' '+t(action==='mask'
      ?'Fundstellen zur Pseudonymisierung übernommen.'
      :'Fundstellen von der Pseudonymisierung ausgenommen.');
  }

  function suppressOne(hit: Finding): void {
    if (!ignoredPlaces.some(entry => spansOverlap(entry, hit))) {
      exclusionCounter++;
      ignoredPlaces = [...ignoredPlaces, {...hit, id: 'ignored-' + exclusionCounter}];
    }
    menu = null;
  }

  function restoreOne(hit: Finding): void {
    if(hit.confidence==='review'){
      setManualMark(hit.start,hit.end,hit.kind);
      return;
    }
    ignoredPlaces = ignoredPlaces.filter(entry => !spansOverlap(entry, hit));
    ignoredTerms = ignoredTerms.filter(term => !sameTerm(term, hit.text));
    menu = null;
  }

  /** The list operates on distinct entities, not synthetic exclusion entries. */
  function toggleGroup(group: TermGroup, enabled: boolean): void {
    if (enabled) {
      if(group.review && group.activeCount===0){
        const suggestion=findings.find(hit=>hit.kind===group.kind
          && sameTerm(hit.text,group.text) && hit.confidence==='review');
        if(suggestion){
          setManualMark(suggestion.start,suggestion.end,suggestion.kind);
          return;
        }
      }
      ignoredTerms = ignoredTerms.filter(term => !sameTerm(term, group.text));
      const matches = findings.filter(hit => hit.kind === group.kind && sameTerm(hit.text, group.text));
      ignoredPlaces = ignoredPlaces.filter(entry => !matches.some(hit => spansOverlap(entry, hit)));
    } else if (!ignoredTerms.some(term => sameTerm(term, group.text))) {
      ignoredTerms = [...ignoredTerms, group.text];
    }
    menu = null;
  }

  function ignoreEverywhere(hit: Finding): void {
    if (!ignoredTerms.some(term => sameTerm(term, hit.text))) {
      ignoredTerms = [...ignoredTerms, hit.text];
    }
    menu = null;
  }

  function changeKind(hit: Finding, kind: Kind): void {
    setManualMark(hit.start, hit.end, kind, !isActive(hit) && rememberSelection);
  }

  function removeManualRule(hit: Finding): void {
    manual = manual.filter(anchor => anchor.id !== hit.id);
    menu = null;
    notice = t("Manuelle Markierung für diesen Text entfernt. Gespeicherte Regeln bleiben bestehen.");
  }

  /** Refine an automatic full-name proposal with two anchored override rules. */
  function splitName(hit: Finding): void {
    const parts = splitFullName(hit);
    if (!parts) {
      notice = t("Vor-/Nachname kann hier nicht eindeutig getrennt werden. Bitte beide Teile einzeln markieren.");
      return;
    }
    manual = [...manual.filter(item => !spansOverlap(item, hit)), ...parts];
    if(!isActive(hit))for(const part of parts)recordLearning(part.text,part.kind);
    ignoredPlaces = ignoredPlaces.filter(item => !spansOverlap(item, hit));
    menu = null;
    notice = t("Vorname und Nachname getrennt. Beide Regeln gelten auch für weitere Vorkommen.");
  }

  function replacementFor(group: TermGroup): string {
    if (group.activeCount === 0) return t("Nicht ersetzt");
    const shifted = prepared.dates.find(entry=>group.kind==='DATE' && sameTerm(entry.original,group.text));
    if(shifted)return shifted.shifted;
    const partial = prepared.partialDates.find(entry=>group.kind==='DATE' && sameTerm(entry.original,group.text));
    if(partial)return partial.shifted;
    return prepared.mapping.find(entry =>
      entry.kind === group.kind && sameTerm(entry.original, group.text)
    )?.token ?? '—';
  }

  type RuleChoice = 'default'|'token'|'synthetic'|'shift-date'|'custom-token';
  function defaultModeLabel(kind:Kind):string{
    if(kind==='DATE')return dateShiftEnabled?t("Datum verschieben"):t("Platzhalter");
    if(supportsSynthetic(kind) && replacementDefault==='synthetic')return t("Pseudonym");
    return t("Platzhalter");
  }
  function ruleMode(kind:Kind,text:string):RuleChoice{
    const mode=replacementRules[replacementKey(kind,text)]?.mode;
    return mode==='shift-date'||mode==='token'||mode==='synthetic'||mode==='custom-token'?mode:'default';
  }
  function setRuleMode(kind:Kind,text:string,mode:RuleChoice):void{
    const key=replacementKey(kind,text);
    const next={...replacementRules};
    if(mode==='default')delete next[key];
    else if(mode==='shift-date' && kind==='DATE')next[key]={mode,kind:'DATE'};
    else if(mode==='synthetic' && supportsSynthetic(kind))next[key]={mode,kind};
    else if(mode==='token')next[key]={mode,kind};
    else return;
    replacementRules=next;
    editingReplacement=null;
  }

  function editReplacement(group: TermGroup): void {
    const key = replacementKey(group.kind, group.text);
    editingReplacement = key;
    const rule = replacementRules[key];
    replacementDraft = rule?.mode === 'custom-token' ? rule.token : replacementFor(group);
    replacementError = '';
  }

  function saveReplacement(group: TermGroup): void {
    const key = replacementKey(group.kind, group.text);
    const token = replacementDraft.trim();
    // Editing a shifted date updates the ONE global offset. Never introduce
    // an inconsistent per-occurrence replacement that breaks chronology.
    if(group.kind==='DATE' && (prepared.dates.some(item=>sameTerm(item.original,group.text)) ||
       prepared.partialDates.some(item=>sameTerm(item.original,group.text)))){
      const order=resolveNumericDateOrder(numericOrder,source);
      const fullOriginal=parseDate(group.text,{numericOrder:order});
      const fullTarget=parseDate(token,{numericOrder:order});
      const partialOriginal=parsePartialDate(group.text,{numericOrder:order});
      const partialTarget=parsePartialDate(token,{numericOrder:order});
      const origIso=fullOriginal?.iso ?? (partialOriginal && partialOriginalIso(partialOriginal));
      const targetIso=fullTarget?.iso ?? (partialTarget && partialOriginalIso(partialTarget));
      const offset=partialOriginal && partialTarget
        ?nearestPartialDateOffset(partialOriginal,partialTarget)
        :origIso && targetIso?calendarDayDifference(origIso,targetIso):null;
      if(offset===null || !Number.isSafeInteger(offset) || offset===0 || Math.abs(offset)>3650){
        replacementError=t("Bitte ein gültiges vollständiges Kalenderdatum wählen (maximal ±3650 Tage, nicht 0).");
        return;
      }
      dateOffset=offset;
      dateOffsetMode='manual';
      editingReplacement=null;
      replacementError='';
      notice=t("Tagesoffset für alle verschobenen Kalenderdaten angepasst.");
      return;
    }
    if (!token) {
      const rules = {...replacementRules};
      delete rules[key];
      replacementRules = rules;
    } else {
      const error = validateCustomToken(token);
      if (error) { replacementError = error; return; }
      if (source.includes(token)) {
        replacementError = t("Der Token kommt bereits im Originaltext vor.");
        return;
      }
      const duplicate = Object.entries(replacementRules).some(([otherKey, rule]) =>
        otherKey !== key && rule.mode === 'custom-token' && rule.token === token
      );
      if (duplicate) {
        replacementError = t("Dieser Ersatzwert wird bereits für eine andere Angabe verwendet.");
        return;
      }
      replacementRules = {...replacementRules, [key]:{mode:'custom-token',kind:group.kind,token}};
    }
    editingReplacement = null;
    replacementError = '';
    notice = t("Ersatzwert aktualisiert. Rückübersetzung bleibt möglich.");
  }

  function onHit(id: string, rect: DOMRect): void {
    quickAction = null;
    menu = { id, ...popoverPosition(rect, 320, 420) };
  }

  function closeMenuOutside(event: MouseEvent): void {
    if(firstRunLanguageMenu && event.target instanceof Node && !firstRunLanguageMenu.contains(event.target)){
      firstRunLanguageMenu.open=false;
    }
    if (!(event.target instanceof Element)) {
      menu = null;
      quickAction = null;
      return;
    }
    if (!event.target.closest('.hit-popover')) menu = null;
    if (!event.target.closest('.selection-popover, .marked-editor')) quickAction = null;
  }

  function resetAll(): void {
    source = '';
    // A confirmed new document must not retain the previous editor undo history.
    editorGeneration++;
    manual = [];
    ignoredPlaces = [];
    ignoredTerms = [];
    replacementRules = {};
    selectionReplacementMode = 'default';
    bulkDeselectedIds = [];
    syntheticSeed = newSyntheticSeed();
    dateShiftEnabled = false;
    dateOffsetMode = 'random';
    analysisError = '';
    dateOffset = randomDateOffset();
    exportSnapshot = null;
    replySnapshot = null;
    markerChoice='auto';
    resultVisible = false;
    void goToStep(1);
    findingsDialog?.close();
    reviewDialog?.close();
    faqDialog?.close();
    copyWarningAcceptedJob=-1;
    editingReplacement = null;
    replacementError = '';
    selectedRange = {from: 0, to: 0};
    quickAction = null;
    reply = '';
    corrections=[];
    correctionNotice=false;
    markedReply=false;
    notice = '';
    menu = null;
  }

  function captureExport():ExportSnapshot{
    return {
      mapping:presented.mapping.map(item=>({...item})),
      shiftedDates:prepared.dates.map(item=>item.shiftedIso),
      partialDates:prepared.partialDates.map(item=>({...item})),
      offset:dateOffset,original:source,markerStyle,numericOrder
    };
  }

  async function copyMasked():Promise<void>{
    if(isAnalyzing || analysisError || !source.trim() || !resultVisible)return;
    if(pending.length && copyWarningAcceptedJob!==latestJob){
      copyWarningDialog?.showModal();
      return;
    }
    const snapshot=captureExport();
    const job=latestJob;
    const generation=editorGeneration;
    clearMaskedCopyFeedback();
    const success=await copy(clipboardText(presented.text,includeAIInstructions,instructionModes(presented),markerStyle),'Pseudonymisierter Text',false);
    if(generation!==editorGeneration)return;
    if(success)exportSnapshot=snapshot;
    if(job!==latestJob)return;
    maskedCopyFeedback=success?'success':'error';
    maskedCopyTimer=window.setTimeout(clearMaskedCopyFeedback,4000);
  }

  async function copyDespiteSuggestions():Promise<void>{
    copyWarningAcceptedJob=latestJob;
    copyWarningDialog?.close();
    await copyMasked();
  }

  async function copy(value: string, label: string, showNotice=true): Promise<boolean> {
    if (!value.trim()) return false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
      } else {
        const field = document.createElement('textarea');
        field.value = value;
        field.setAttribute('readonly', '');
        field.style.position = 'fixed';
        field.style.opacity = '0';
        document.body.appendChild(field);
        field.select();
        const success = document.execCommand('copy');
        field.remove();
        if (!success) throw new Error('copy failed');
      }
      if(showNotice)notice = t(label) + ' ' + t('kopiert.');
      return true;
    } catch {
      if(showNotice)notice = t("Automatisches Kopieren nicht verfügbar. Bitte Text manuell auswählen.");
      return false;
    }
  }
</script>

<svelte:head>
  <title>Anonymat {appVersion} · {t('Lokale Pseudonymisierung')}</title>
  <meta name="description" content={t('Anonymat 2.0 – Texte lokal pseudonymisieren und wiederherstellen. Offline und ohne Datenübertragung.')} />
</svelte:head>

<svelte:window onclick={closeMenuOutside} onkeydown={event=>{
  if(event.key==='Escape'){
    menu=null;
    quickAction=null;
  }
}} />

<div class="app-shell">
  <dialog class="first-run-dialog" bind:this={firstRunDialog} aria-labelledby="first-run-title" aria-describedby="first-run-summary" oncancel={event=>event.preventDefault()}>
    <div class="first-run-header">
      <div class="first-run-heading">
        <svg class="first-run-symbol" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.75" aria-hidden="true">
          <path d="M10.3 3.9 2.1 18.1a2 2 0 0 0 1.7 3h16.4a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/>
          <path d="M12 9v4.5M12 17h.01"/>
        </svg>
        <h2 id="first-run-title">{t("Wichtiger Hinweis zur Pseudonymisierung")}</h2>
      </div>
      <details class="first-run-language" bind:this={firstRunLanguageMenu}>
        <summary class="first-run-language-toggle" aria-label={t("Sprache ändern")} title={t("Sprache ändern")}>
          <span aria-hidden="true">{language==='de'?'🇩🇪':'🇬🇧'}</span>
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg>
        </summary>
        <div class="first-run-language-menu" role="group" aria-label={t("Sprache wählen")}>
          <div class="first-run-language-caption">{t("Sprache")}</div>
          <button type="button" class="first-run-language-choice" aria-pressed={languagePreference==='auto'} onclick={()=>chooseFirstRunLanguage('auto')}>
            <span aria-hidden="true">{browserLanguage==='de'?'🇩🇪':'🇬🇧'}</span>
            <span>{t(browserLanguage==='de'?'Automatisch (Deutsch)':'Automatisch (Englisch)')}</span>
          </button>
          <button type="button" class="first-run-language-choice" aria-pressed={languagePreference==='de'} onclick={()=>chooseFirstRunLanguage('de')}>
            <span aria-hidden="true">🇩🇪</span><span>Deutsch</span>
          </button>
          <button type="button" class="first-run-language-choice" aria-pressed={languagePreference==='en'} onclick={()=>chooseFirstRunLanguage('en')}>
            <span aria-hidden="true">🇬🇧</span><span>English</span>
          </button>
        </div>
      </details>
    </div>
    <div class="settings-body first-run-body">
      <p id="first-run-summary">{t("Anonymat unterstützt die Pseudonymisierung von Texten, garantiert aber weder eine vollständige noch eine fehlerfreie Erkennung. Persönliche Angaben können übersehen, falsch ersetzt oder durch den Zusammenhang weiterhin erkennbar sein. Das Ergebnis ist nicht automatisch anonym.")}</p>
      <p>{t("Prüfe jeden Ergebnistext vollständig, bevor du ihn kopierst oder weitergibst. Für die Freigabe und den verantwortungsvollen Umgang mit personenbezogenen Daten bist du selbst verantwortlich.")}</p>
      <p>{t("Die Verarbeitung deiner Texte erfolgt lokal im Browser auf deinem Gerät. Anonymat sendet diese Texte nicht an einen Server. Erst wenn du Inhalte selbst kopierst oder an externe Dienste weitergibst, verlassen sie diesen Bereich. Das optionale Gedächtnis speichert einzelne bestätigte Begriffe nur in deinem Browserprofil.")}</p>
      <label class="first-run-ack">
        <input type="checkbox" bind:checked={firstRunConfirmed} />
        <span>{t("Ich habe den Hinweis gelesen und verstanden.")}</span>
      </label>
    </div>
    <div class="review-actions">
      <button type="button" class="primary-button" disabled={!firstRunConfirmed} onclick={acknowledgeFirstRun}>{t("Verstanden – Anonymat starten")}</button>
    </div>
  </dialog>
  <header class="topbar">
    <div class="brand">
      <div class="brand-mark" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round">
          <path d="M12 2.5 20 6v5.5c0 5.2-3.3 8.5-8 10-4.7-1.5-8-4.8-8-10V6l8-3.5Z"/>
          <path d="m8.5 12 2.3 2.3 4.8-4.8" stroke-linecap="round"/>
        </svg>
      </div>
      <h1 class="brand-name">Anonymat</h1>
    </div>
    {#if import.meta.env.PROD}
      <a class="app-download topbar-download" href={downloadUrl.href} download={downloadName} aria-label={t("HTML-App herunterladen")} title={t("HTML-App herunterladen")}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/></svg>
        <span>{t("HTML herunterladen")}</span>
      </a>
    {/if}
    <div class="topbar-actions">
      <button class="faq-trigger" type="button" onclick={() => {quickAction=null;menu=null;faqDialog?.showModal();}}>{t("Hilfe & FAQ")}</button>
      <button class="settings-trigger" type="button" onclick={openSettings} aria-label={t("Einstellungen öffnen")}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v2m0 14v2M3 12h2m14 0h2M5.6 5.6 7 7m10 10 1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4"/><circle cx="12" cy="12" r="4"/></svg>
        <span>{t("Einstellungen")}</span>
      </button>
      <button class="about-trigger" type="button" onclick={openAbout} aria-label={t("Über Anonymat")} title={t("Über Anonymat")}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5h.01"/></svg>
        <span>{t("Über Anonymat")}</span>
      </button>
      <button class="reset-button" type="button" onclick={requestReset} aria-label={t("Neuer Text")} title={t("Neuer Text")} disabled={!source && !reply && !exportSnapshot}>↺ <span>{t("Neuer Text")}</span></button>
    </div>
  </header>

  <main class="main-content">

    {#if analysisError || (progressVisible && workflowStep!==1)}
      <section class="analysis-banner" aria-label={t("Analysefortschritt")} role="status">
        <div class="analysis-banner-content">
          <div>
            <strong>{analysisError ? t("Analyse unterbrochen") : t("Text wird geprüft…")}</strong>
            <p>{t(analysisError || analysisStatus)}</p>
          </div>
          {#if isAnalyzing}
            <button type="button" class="secondary-button" onclick={cancelAnalysis}>{t("Abbrechen")}</button>
          {:else}
            <button type="button" class="secondary-button" onclick={retryAnalysis}>{t("Erneut analysieren")}</button>
          {/if}
        </div>
        {#if isAnalyzing}
          <progress value={analysisProgress} max="100" aria-label={t("Analysefortschritt")}></progress>
        {/if}
      </section>
    {/if}

    <div class="workflow-viewport">
      <div class="workflow-track" style:transform={'translateY(-'+((workflowStep-1)*100)+'%)'}>
      <section class="workflow-stage" data-step="1" inert={workflowStep!==1} aria-hidden={workflowStep!==1} aria-labelledby="workflow-heading-1">
    <div class="step-heading">
      <div class="step-number">1</div>
      <div>
        <h2 id="workflow-heading-1" tabindex="-1">{t("Originaltext bearbeiten")}</h2>
      </div>
    </div>



    <div class="editing-workspace">
      <section class="panel editor-panel" aria-labelledby="source-title">
        <div class="panel-heading">
          <div>
            <div class="panel-title-row">
              <h3 id="source-title">{t("Originaltext")}</h3>
              <details class="legend-help">
                <summary title={t("Markierungsfarben erklären")} aria-label={t("Bedeutung der Markierungsfarben")}>?</summary>
                <div class="legend-tooltip">{t("Grün: wird pseudonymisiert. Orange mit gestrichelter Linie: Vorschlag, bisher nicht ersetzt. Klicken oder antippen zeigt Details.")}</div>
              </details>
            </div>
          </div>
          <span class="quiet-count">{source.length.toLocaleString(language==='de'?'de-DE':'en-US')} {t('Zeichen')}</span>
        </div>
        {#key editorGeneration}
        <MarkedEditor bind:this={markedEditor} language={language} value={source} marks={editorMarks} onChange={onSourceChange} onSelect={onSelect} onHit={onHit} onViewportChange={onEditorViewportChange} />
        {/key}
        <div class="editor-actions source-actions">
          <button type="button" class="secondary-button" onclick={() => { quickAction=null; menu=null; if(pendingGroups.length)reviewDialog?.showModal();else findingsDialog?.showModal(); }}>
            {#if pendingGroups.length}{t('Vorschläge prüfen')} ({pendingGroups.length}){:else}{t('Ersetzungen anzeigen')} ({groups.length}){/if}
          </button>
          <div class="analysis-next" class:analyzing={progressVisible} class:pending-analysis={isAnalyzing}>
            <button type="button" class="primary-button analysis-next-button" onclick={openResult} disabled={!source.trim() || isAnalyzing || !!analysisError} aria-busy={isAnalyzing} title={isAnalyzing?t(analysisStatus):undefined}>
              {#if progressVisible}
                <span class="analysis-next-fill" aria-hidden="true" style:width={analysisProgress+'%'}></span>
              {/if}
              <span class="analysis-next-label">{t("Pseudonymisierten Text prüfen")}</span>
              <span class="analysis-next-arrow" aria-hidden="true">↓</span>
            </button>
            {#if isAnalyzing}
              <button type="button" class="analysis-next-cancel" onclick={cancelAnalysis} aria-label={t("Abbrechen")} title={t("Abbrechen")}>×</button>
              {#if progressVisible}
              <progress class="analysis-next-progress" value={analysisProgress} max="100" aria-label={t("Analysefortschritt")}></progress>
              <span class="analysis-next-status" role="status">{t(analysisStatus)}</span>
              {/if}
            {/if}
          </div>
        </div>
      </section>
    </div>

      </section>
      <section class="workflow-stage" data-step="2" inert={workflowStep!==2} aria-hidden={workflowStep!==2} aria-labelledby="workflow-heading-2">
    <div class="step-heading second-step">
      <div class="step-number">2</div>
      <div>
        <h2 id="workflow-heading-2" tabindex="-1">{t("Pseudonymisierten Text prüfen")}</h2>
      </div>
    </div>

    <section class="panel output-panel" aria-labelledby="result-title">
      <div class="panel-heading output-toolbar">
        <div>
          <h3 id="result-title">{t("Pseudonymisierter Text")}</h3>
          <div class="copy-feedback" class:copy-feedback-error={maskedCopyFeedback==='error'} role="status">
            {#if resultVisible && maskedCopyFeedback==='success'}
              {t("Pseudonymisierter Text in die Zwischenablage kopiert.")}
            {:else if resultVisible && maskedCopyFeedback==='error'}
              {t("Automatisches Kopieren nicht verfügbar. Bitte Text manuell auswählen.")}
            {/if}
          </div>
        </div>
        <div class="marker-copy-controls">
          <label class="marker-style-control">
            {t("Markierungsart")}
            <select class="menu-input" value={markerStyle} disabled={!resultVisible||isAnalyzing}
              onchange={event=>{markerChoice=event.currentTarget.value as MarkerStyle;clearMaskedCopyFeedback();}}>
              {#each Object.entries(MARKER_PAIRS) as [style,pair]}
                <option value={style}>{t(markerLabels[style as MarkerStyle])}{pair[0] ? ' ('+pair.join('…')+')' : ''}</option>
              {/each}
            </select>
          </label>
          <button class="primary-button output-copy-button" class:copy-success={maskedCopyFeedback==='success'} type="button" aria-label={t("Text kopieren")} onclick={copyMasked} disabled={!resultVisible || !source.trim() || isAnalyzing || !!analysisError}>
            <span aria-hidden="true">{maskedCopyFeedback==='success'?'✓':'⧉'}</span> {maskedCopyFeedback==='success'?t("Kopiert!"):t("Text kopieren")}
          </button>
        </div>
      </div>
      <div class="preview" aria-live="polite">
        {#if !resultVisible}
          <div class="preview-gate">
            <button type="button" class="secondary-button" onclick={openResult} disabled={!source.trim() || isAnalyzing || !!analysisError}>{t("Pseudonymisierten Text anzeigen")}</button>
          </div>
        {:else if isAnalyzing}
          <span class="preview-empty">{t("Analyse läuft – vor der vollständigen Prüfung wird kein Text freigegeben.")}</span>
        {:else if analysisError}
          <span class="preview-empty">{t("Analyse nicht abgeschlossen. Bitte erneut analysieren.")}</span>
        {:else if source.trim()}
          {#each preview as part}
            {#if part.review}
              <button type="button" class="preview-suggestion" title={t("Vorschlag – noch nicht pseudonymisiert. Zur Prüfung klicken.")} onclick={reviewIndividually}>{part.value}</button>
            {:else if part.replaced}
              <span class:placeholder-token={part.mode==='token'}
                class:replacement-mark={part.mode!=='token'}
                class:shifted-date-mark={part.mode==='shift-date'}
                title={part.mode==='shift-date'?t("Verschobenes Datum"):part.mode==='synthetic'?t("Ersetzt durch Pseudonym"):t("Ersetzt durch Platzhalter")}>{part.value}</span>
            {:else if part.token}<span class="placeholder-token">{part.value}</span>{:else}{part.value}{/if}
          {/each}
        {:else}
          <span class="preview-empty">{t("Hier erscheint die Vorschau mit den ersetzten Angaben.")}</span>
        {/if}
      </div>
      <div class="result-notices">
      {#if resultVisible && markerStyle==="none"}
        <p class="inline-warning">{t("Ohne Klammern sind neue verschobene Daten nicht eindeutig erkennbar. Unbekannte Angaben bleiben zur Prüfung stehen.")}</p>
      {:else if resultVisible && markerCollides(source,markerStyle)}
        <p class="inline-warning">{t("Diese Markierungsart kommt bereits im Original vor. Wähle möglichst Klammern, die dort nicht vorkommen.")}</p>
      {/if}
      {#if resultVisible && pending.length}
        <div class="proposal-review-banner" role="status">
          <div class="proposal-review-copy">
            <strong>{pendingGroups.length} {pendingGroups.length===1?t('Vorschlag ist'):t('Vorschläge sind')} {t('noch ungeprüft')}</strong>
            <p>{t("Orange markierte Angaben stehen weiterhin unverändert im Text und können Personen identifizierbar machen.")}</p>
          </div>
          <button type="button" class="secondary-button" onclick={() => reviewDialog?.showModal()}>{t("Vorschläge prüfen")}</button>
        </div>
      {/if}
      {#if resultVisible && prepared.warnings.length}
        <div class="inline-warning">{prepared.warnings.map(message=>translateDiagnostic(language,message)).join(' ')}</div>
      {/if}
      {#if resultVisible && source.trim() && !isAnalyzing && !analysisError && prepared.mapping.length === 0 && prepared.dates.length === 0 && prepared.partialDates.length === 0}
        <div class="inline-warning">{t("Es sind keine Angaben markiert. Bitte prüfe den Originaltext, bevor du ihn weitergibst.")}</div>
      {/if}
      </div>
      <div class="editor-actions">
        <button type="button" class="secondary-button" onclick={()=>goToStep(1)}>↑ {t("Originaltext bearbeiten")}</button>
        <button type="button" class="primary-button" onclick={()=>goToStep(3)} disabled={!resultVisible || isAnalyzing || !!analysisError}>{t("KI-Antwort einfügen")} ↓</button>
      </div>
    </section>
      </section>
      <section class="workflow-stage" data-step="3" inert={workflowStep!==3} aria-hidden={workflowStep!==3} aria-labelledby="workflow-heading-3">
    <div class="step-heading third-step">
      <div class="step-number">3</div>
      <div>
        <h2 id="workflow-heading-3" tabindex="-1">{t("KI-Antwort zurückübersetzen")}</h2>
      </div>
    </div>

    {#snippet markedText(input:boolean)}
      {#each restoreParts as part}{#if part.change}<button
        type="button" class="restoration-mark" class:restore-review-mark={part.change.status==='review'}
        data-status={part.change.status} onclick={()=>editRestoration(part.change!)}
        aria-label={t(restoreLabels[part.change.status])+': '+(input?part.input:part.output||t('Entfernt'))}
        title={t(restoreLabels[part.change.status])}>{input?part.input:part.output||'∅'}</button>{:else}{input?part.input:part.output}{/if}{/each}
    {/snippet}
    <div class="restore-grid">
      <section class="panel" aria-labelledby="reply-title">
        <div class="panel-heading">
          <div><h3 id="reply-title">{t("Antwort der KI")}</h3></div>
          <button type="button" class="secondary-button" aria-pressed={markedReply} disabled={!reply.trim()}
            onclick={()=>markedReply=!markedReply}>{t("Markierungen")}</button>
        </div>
        <textarea class="reply-editor" hidden={markedReply} value={reply}
          onbeforeinput={rememberReplySelection} oninput={event=>updateReply(event.currentTarget.value)} spellcheck="false"
          placeholder={t("Hier die Antwort von ChatGPT oder einem anderen Tool mit [PERSON_001] usw. einfügen ...")}
          aria-label={t("KI-Antwort mit Platzhaltern")}></textarea>
        {#if markedReply}<div class="restore-preview reply-marked">{@render markedText(true)}</div>{/if}
      </section>
      <section class="panel" aria-labelledby="restored-title">
        <div class="panel-heading">
          <div><h3 id="restored-title">{t("Wiederhergestellter Text")}</h3></div>
          <button class="secondary-button" type="button" disabled={!correctedText.trim()} onclick={() => copy(correctedText, 'Wiederhergestellter Text')}>⧉ {t('Kopieren')}</button>
        </div>
        <div class="restore-preview">{#if reply.trim()}{@render markedText(false)}{:else}<span class="preview-empty">{t("Die Rückübersetzung wird hier angezeigt.")}</span>{/if}</div>
        {#if replySnapshot && exportSnapshot && replySnapshot!==exportSnapshot}
          <div class="inline-warning restoration-export-notice">
            <span>{t("Für diese KI-Antwort gilt eine frühere Zuordnung.")}</span>
            <button type="button" class="secondary-button" onclick={()=>replySnapshot=exportSnapshot}>{t("Letzten Export verwenden")}</button>
          </div>
        {/if}
        {#if correctionNotice}
          <div class="inline-warning" role="status">{t("Die KI-Antwort wurde an einer korrigierten Stelle geändert. Bitte diese Stelle erneut prüfen.")}</div>
        {/if}
        {#if reply.trim()}
          {#if restoreReviewStatus==='checking'}
            <p class="settings-note" role="status">{t("Rückübersetzung wird geprüft…")}</p>
          {:else if restoreReviewStatus==='error'}
            <div class="inline-warning" role="alert">{t("Prüfung der Rückübersetzung fehlgeschlagen. Bitte Text manuell prüfen.")}</div>
          {:else if restoreReviewStatus==='done' && reviewChanges.filter(change=>change.status==='review').length}
            <div class="inline-warning" role="status">{reviewChanges.filter(change=>change.status==='review').length} {t("markierte Stellen sind möglicherweise neu oder nicht wiederhergestellt. Bitte prüfen.")}</div>
          {:else if restoreReviewStatus==='done'}
            <p class="settings-note" role="status">{t("Keine weiteren Auffälligkeiten erkannt. Bitte den Text trotzdem prüfen.")}</p>
          {/if}
        {/if}
        {#if reply.trim() && restored.warnings.length}
          <div class="inline-warning">{restored.warnings.map(message=>translateDiagnostic(language,message)).join(' ')}</div>
        {/if}
      </section>
    </div>

    <dialog class="restoration-dialog" bind:this={correctionDialog} aria-labelledby="restoration-dialog-title">
      {#if selectedChange}
        <form method="dialog" class="restoration-form">
          <h3 id="restoration-dialog-title">{t(restoreLabels[selectedChange.status])}</h3>
          <p><strong>{t("Antwort der KI")}</strong><br><span>{reply.slice(selectedChange.start,selectedChange.end)}</span></p>
          <label>{t("Text an dieser Stelle")}
            <textarea rows="3" bind:value={correctionDraft}></textarea>
          </label>
          {#if replyMapping.length}
            <label>{t("Zuordnung auswählen")}
              <select value="" onchange={event=>{
                const option=event.currentTarget.value;
                if(option!=='')correctionDraft=replyMapping[Number(option)].original;
                event.currentTarget.value='';
              }}>
                <option value="">{t("Bitte auswählen")}</option>
                {#each replyMapping as item,index}<option value={index}>{item.token} → {item.original}</option>{/each}
              </select>
            </label>
          {/if}
          <div class="restoration-actions">
            <button type="button" class="primary-button" onclick={()=>applyRestoration(correctionDraft)}>{t("Stelle übernehmen")}</button>
            <button type="button" class="secondary-button" onclick={()=>applyRestoration(reply.slice(selectedChange!.start,selectedChange!.end))}>{t("KI-Text beibehalten")}</button>
            {#if selectedChange.status==='manual'}
              <button type="button" class="secondary-button" onclick={()=>applyRestoration()}>{t("Automatische Zuordnung")}</button>
            {/if}
            <button class="secondary-button">{t("Schließen")}</button>
          </div>
        </form>
      {/if}
    </dialog>
    <div class="editor-actions workflow-restore-actions">
      <button type="button" class="secondary-button" onclick={()=>goToStep(2)}>↑ {t("Zum pseudonymisierten Text")}</button>
      <button type="button" class="secondary-button" onclick={()=>goToStep(1)}>{t("Originaltext bearbeiten")}</button>
    </div>
      </section>
      </div>
    </div>
    {#if notice}<div class="toast workflow-toast" role="status">{t(notice)}</div>{/if}
  </main>

  <footer class="site-footer"><span>Anonymat {appVersion} · Open Source</span><span>{t("Automatische Erkennung ist nicht vollständig – vor Weitergabe prüfen.")}</span></footer>

      <dialog class="findings-dialog" bind:this={findingsDialog} aria-labelledby="findings-title">
        <div class="panel-heading">
          <div>
            <h3 id="findings-title">{t("Erkannte Angaben")}</h3>
          </div>
          <div class="findings-dialog-actions">{#if pendingGroups.length}<button type="button" class="secondary-button" onclick={() => { findingsDialog?.close(); reviewDialog?.showModal(); }}>{t("Vorschläge prüfen")} ({pendingGroups.length})</button>{/if}<form method="dialog"><button class="settings-close" type="submit" aria-label={t("Ersetzungen schließen")}>×</button></form></div>
        </div>
        <div class="findings-body">
          {#if groups.length === 0}
            <div class="empty-state">
              <div class="empty-symbol" aria-hidden="true">⌕</div>
              <strong>{t("Noch keine Treffer")}</strong>
              <p>{t("Markiere Textstellen direkt im Originaltext.")}</p>
            </div>
          {:else}
            <label class="remember-selection"><input type="checkbox" aria-label={t("Dauerhaft merken")} checked={rememberSelection} disabled={!memoryStartupReady} onchange={event=>chooseRememberSelection(event.currentTarget.checked)}/><span>{t("Dauerhaft merken")}<small class="remember-explanation">{t("Originalbegriff im Browserprofil speichern; auch für spätere Texte. Aktiviert ggf. frühere Regeln.")}</small></span></label>
            <div class="list-caption">{active.length} {t('von')} {findings.length} {t('Textstellen aktiv')} · {groups.length} {t('unterschiedliche Begriffe')}</div>
            <div class="findings-list">
              {#each groups as group (group.key)}
                <div class="finding-row" class:muted-finding={group.activeCount === 0 && !pendingGroups.some(entry=>entry.key===group.key)}>
                  <input type="checkbox" checked={group.activeCount > 0}
                    aria-label={group.text + ' '+t('im ganzen Text pseudonymisieren')}
                    onchange={event => toggleGroup(group, event.currentTarget.checked)} />
                  <span class="finding-details">
                    <span class="finding-value">{group.text} {#if group.count > 1}<span class="count-inline">× {group.count}</span>{/if}</span>
                    <span class="finding-meta">{t(KIND_LABELS[group.kind])} · {group.manual ? t("Manuell bestätigt") : group.learned ? t("Lokal gelernt") : t("Mustererkennung")}
                      {#if pendingGroups.some(entry=>entry.key===group.key)} · {t('Vorschlag – nicht pseudonymisiert')}{:else if group.activeCount === 0} · {t('Ignoriert')}{:else if group.activeCount < group.count} · {group.activeCount}/{group.count} {t('aktiv')}{/if}
                    </span>
                    {#if group.activeCount > 0}
                      {#if editingReplacement === replacementKey(group.kind,group.text)}
                        <form class="replacement-editor" onsubmit={(event) => { event.preventDefault(); saveReplacement(group); }}>
                          <input type="text" aria-label={t('Ersatzwert für ')+group.text} bind:value={replacementDraft} spellcheck="false" />
                          <button type="submit">{t("Speichern")}</button>
                          <button type="button" onclick={() => editingReplacement = null}>{t("Abbrechen")}</button>
                          {#if group.kind==='DATE' && prepared.dates.some(item=>sameTerm(item.original,group.text))}
                            <div>{t("Ändert den gemeinsamen Tagesoffset für alle verschobenen Daten.")}</div>
                          {/if}
                          {#if replacementError}<div class="replacement-error">{t(replacementError)}</div>{/if}
                        </form>
                      {:else}
                        <div class="replacement-inline">
                          <span class="replacement-arrow" aria-hidden="true">→</span>
                          <code>{replacementFor(group)}</code>
                          <button type="button" aria-label={t('Ersatzwert für ')+group.text+t(' bearbeiten')} onclick={() => editReplacement(group)}>{t("Ändern")}</button>
                        </div>
                      {/if}
                    {/if}
                    {#if pendingGroupKeys.has(group.key) && group.activeCount>0}
                      <button type="button" class="restore-group-button" onclick={()=>{
                        const candidate=pending.find(hit=>hit.kind===group.kind && sameTerm(hit.text,group.text));
                        if(candidate)setManualMark(candidate.start,candidate.end,candidate.kind);
                      }}>{t("Offenen Vorschlag übernehmen")}</button>
                    {/if}
                    {#if group.activeCount>0 && group.activeCount<group.count}
                      <button type="button" class="restore-group-button" onclick={() => toggleGroup(group,true)}>{t("Alle Stellen wieder ersetzen")}</button>
                    {/if}
                    {#if learnedKeyForGroup(group)}
                      <button type="button" class="forget-learned-button"
                        aria-label={t('Aus lokalem Gedächtnis löschen: ')+group.text}
                        title={t("Dauerhafte Regel für zukünftige Texte löschen")}
                        onclick={() => {const key=learnedKeyForGroup(group);if(key)void forgetLearned(key);}}>
                        {t("Aus Gedächtnis löschen")}
                      </button>
                    {/if}
                    {#if group.activeCount>0}
                      <label class="replacement-mode-control">
                        {t("Ersetzen durch")}
                        <select aria-label={t('Ersetzungsmethode für ')+group.text}
                          value={ruleMode(group.kind,group.text)}
                          onchange={event => setRuleMode(group.kind,group.text,event.currentTarget.value as RuleChoice)}>
                          <option value="default">{t('Standard')} ({defaultModeLabel(group.kind)})</option>
                          <option value="token">{t("Platzhalter")}</option>
                          {#if supportsSynthetic(group.kind)}<option value="synthetic">{t("Pseudonym")}</option>{/if}
                          {#if group.kind==='DATE'}<option value="shift-date">{t("Datum verschieben")}</option>{/if}
                          {#if ruleMode(group.kind,group.text)==='custom-token'}<option value="custom-token">{t("Eigener Platzhalter")}</option>{/if}
                        </select>
                      </label>
                    {/if}
                  </span>
                </div>
              {/each}
            </div>
          {/if}
        </div>
      </dialog>

  <dialog class="copy-warning-dialog" bind:this={copyWarningDialog} aria-labelledby="copy-warning-title">
    <div class="settings-header">
      <h2 id="copy-warning-title">{t("Ungeprüfte Vorschläge im Text")}</h2>
      <form method="dialog"><button type="submit" class="settings-close" aria-label={t("Kopierwarnung schließen")}>×</button></form>
    </div>
    <div class="settings-body">
      <p>{#if pendingGroups.length===1}{t('Ein Vorschlag ist noch ungeprüft und steht im pseudonymisierten Text unverändert.')}{:else}{pendingGroups.length} {t('Vorschläge sind noch ungeprüft und stehen im pseudonymisierten Text unverändert.')}{/if}</p>
      <p>{t("Der Text kann dadurch identifizierende Angaben enthalten. Bitte prüfe ihn, bevor du ihn weitergibst.")}</p>
      <div class="copy-warning-terms" aria-label={t("Ungeprüfte Begriffe")}>
        {#each pendingGroups.slice(0,5) as group}
          <span>{group.text}</span>
        {/each}
        {#if pendingGroups.length>5}<span>{t('und')} {pendingGroups.length-5} {t('weitere')}</span>{/if}
      </div>
    </div>
    <div class="review-actions">
      <button type="button" class="secondary-button" onclick={() => copyWarningDialog?.close()}>{t("Abbrechen")}</button>
      <button type="button" class="secondary-button" onclick={() => {copyWarningDialog?.close();reviewIndividually();}}>{t("Vorschläge prüfen")}</button>
      <button type="button" class="primary-button" onclick={() => {void copyDespiteSuggestions();}}>{t("Trotzdem kopieren")}</button>
    </div>
  </dialog>

  <dialog class="review-dialog" bind:this={reviewDialog} aria-labelledby="review-title">
    <div class="settings-header">
      <h2 id="review-title">{t("Vorschläge zur Pseudonymisierung")}</h2>
      <form method="dialog"><button type="submit" class="settings-close" aria-label={t("Vorschläge schließen")}>×</button></form>
    </div>
    <div class="settings-body">
      <p>{t('Die Mustererkennung hat')} {pendingGroups.length} {t('mögliche personenbezogene Begriffe gefunden. Sie wurden noch nicht pseudonymisiert.')}</p>
      <p>{t("Du kannst alle übernehmen oder die Vorschläge einzeln prüfen.")}</p>
      <label class="remember-selection"><input type="checkbox" aria-label={t("Dauerhaft merken")} checked={rememberSelection} disabled={!memoryStartupReady} onchange={event=>chooseRememberSelection(event.currentTarget.checked)}/><span>{t("Dauerhaft merken")}<small class="remember-explanation">{t("Originalbegriff im Browserprofil speichern; auch für spätere Texte. Aktiviert ggf. frühere Regeln.")}</small></span></label>
      <p class="settings-note">{t("Bitte prüfe auch bei einer Sammelübernahme den vollständigen Ergebnistext.")}</p>
    </div>
    <div class="review-actions">
      <button type="button" class="secondary-button" onclick={() => reviewDialog?.close()}>{t("Später")}</button>
      <button type="button" class="secondary-button" onclick={reviewIndividually}>{t("Einzeln prüfen")}</button>
      <button type="button" class="primary-button" onclick={()=>acceptAllSuggestions()}>{t("Alle übernehmen")}</button>
    </div>
  </dialog>

  <dialog class="reset-dialog" bind:this={resetDialog} aria-labelledby="reset-title" aria-describedby="reset-description">
    <div class="settings-header">
      <div><h2 id="reset-title">{t("Neuen Text beginnen?")}</h2></div>
      <form method="dialog"><button type="submit" class="settings-close" aria-label={t("Abbrechen")}>×</button></form>
    </div>
    <div class="settings-body reset-dialog-body">
      <p id="reset-description">{t("Der aktuelle Originaltext, alle Markierungen, Ersetzungen und die KI-Antwort werden verworfen. Eine spätere Rückübersetzung dieses Textes ist danach nicht mehr möglich. Dieser Vorgang kann nicht rückgängig gemacht werden.")}</p>
      <p>{t("Dauerhaft gelernte Begriffe und gespeicherte Voreinstellungen bleiben erhalten.")}</p>
    </div>
    <div class="review-actions">
      <form method="dialog"><button type="submit" class="secondary-button reset-cancel-button">{t("Abbrechen")}</button></form>
      <button type="button" class="reset-confirm-button" onclick={confirmReset}>{t("Verwerfen und neu beginnen")}</button>
    </div>
  </dialog>

  <dialog class="about-dialog" bind:this={aboutDialog} aria-labelledby="about-title">
    <div class="settings-header">
      <div><h2 id="about-title">{t("Über Anonymat")}</h2><p>Version {appVersion} · Open Source</p></div>
      <form method="dialog"><button type="submit" class="settings-close" aria-label={t("Info schließen")}>×</button></form>
    </div>
    <div class="settings-body faq-body">
      <section>
        <h3>{t("Projekt & Lizenz")}</h3>
        <p>{t("Anonymat ist ein frei verfügbares, quelloffenes Hilfsmittel zur lokalen Pseudonymisierung. Es benötigt keine Installation und funktioniert als HTML-Datei auch offline.")}</p>
        <div class="about-links">
          <a href={repositoryUrl} target="_blank" rel="noopener noreferrer">GitHub · {t("Projekt & Quellcode")} ↗</a>
          <a href={repositoryUrl+'/releases'} target="_blank" rel="noopener noreferrer">{t("Versionen & Downloads")} ↗</a>
          <a href={repositoryUrl+'/blob/main/LICENSE'} target="_blank" rel="noopener noreferrer">GPL-3.0 ↗</a>
          <a href={repositoryUrl+'/issues'} target="_blank" rel="noopener noreferrer">{t("Fehler melden")} ↗</a>
        </div>
      </section>
      <section>
        <h3>{t("Versionsprüfung")}</h3>
        <p>{t("Installierte Version:")} {appVersion}</p>
        <label class="remember-selection">
          <input type="checkbox" checked={includePrereleases} disabled={releaseStatus==='loading'}
            onchange={event=>{includePrereleases=event.currentTarget.checked;availableRelease=null;releaseStatus='idle';}}/>
          <span>{t("Auch Vorabversionen berücksichtigen")}</span>
        </label>
        <p>{t("Nur auf Klick wird GitHub nach veröffentlichten Versionen gefragt. Dabei werden keine Texte, Ersetzungen oder gespeicherten Begriffe übertragen.")}</p>
        <button type="button" class="secondary-button" disabled={releaseStatus==='loading'} onclick={()=>void checkForRelease()}>
          {t(releaseStatus==='loading'?"Versionen werden geprüft…":"Nach Updates suchen")}
        </button>
        {#if releaseStatus==='ready' && availableRelease}
          <div role="status">
            <p>{t("Verfügbare Version:")} {availableRelease.version} · {t(availableRelease.prerelease?"Vorabversion":"Stabile Version")}</p>
            <p>{t(compareVersions(availableRelease.version,appVersion)>0?"Eine neuere Version ist verfügbar.":compareVersions(availableRelease.version,appVersion)===0?"Diese Version ist aktuell.":"Die installierte Version ist neuer als die gefundene Veröffentlichung.")}</p>
            <a href={availableRelease.url} target="_blank" rel="noopener noreferrer">{t("Veröffentlichung öffnen")} ↗</a>
          </div>
        {:else if releaseStatus==='error'}
          <p role="status">{t("Versionsprüfung nicht möglich. Prüfe die Internetverbindung oder öffne die Versionsseite manuell.")}</p>
        {/if}
      </section>
      <section>
        <h3>{t("Haftung & Verantwortung")}</h3>
        <p>{t("Die Software wird ohne Gewährleistung für Richtigkeit, Vollständigkeit oder Eignung für einen bestimmten Zweck bereitgestellt. Eine Haftung wird im gesetzlich zulässigen Umfang ausgeschlossen.")}</p>
        <p>{t("Pseudonymisierung ist keine garantierte Anonymisierung. Prüfe den gesamten Ergebnistext vor jeder Weitergabe. Du bist selbst für den rechtmäßigen Umgang mit personenbezogenen Daten und die Auswahl externer Dienste verantwortlich.")}</p>
      </section>
      <section>
        <h3>{t("Datenschutz & Offline-Nutzung")}</h3>
        <p>{t("Deine Texte und Zuordnungen werden lokal verarbeitet und nicht an einen Server gesendet. Der HTML-Download enthält ausschließlich die Programmdatei, keine Eingaben, Ersetzungen oder gespeicherten Begriffe.")}</p>
        {#if import.meta.env.PROD}
          <a class="app-download about-download" href={downloadUrl.href} download={downloadName}>{t("HTML-App herunterladen")} · {appVersion}</a>
        {/if}
      </section>
    </div>
    <div class="settings-footer"><form method="dialog"><button type="submit" class="primary-button">{t("Schließen")}</button></form></div>
  </dialog>

  <dialog class="faq-dialog" bind:this={faqDialog} aria-labelledby="faq-title">
    <div class="settings-header">
      <div><h2 id="faq-title">{t("Hilfe & FAQ")}</h2></div>
      <form method="dialog"><button type="submit" class="settings-close" aria-label={t("Hilfe schließen")}>×</button></form>
    </div>
    <div class="faq-body settings-body">
      <section>
        <h3>{t("Wofür ist Anonymat da?")}</h3>
        <p>{t("Anonymat hilft dir, Texte zu pseudonymisieren: Persönliche Angaben werden durch Platzhalter oder erfundene Ersatzidentitäten ersetzt, Datumsangaben können verschoben werden. Du kannst den Text danach für die Nutzung mit einer KI vorbereiten.")}</p>
      </section>
      <section>
        <h3>{t("Warum läuft Anonymat im Browser?")}</h3>
        <p>{t("Dein Browser lädt das Programm wie eine Webseite und führt es dann auf deinem eigenen Gerät aus. Du musst nichts installieren.")}</p>
      </section>
      <section>
        <h3>{t("Werden meine Texte oder Änderungen übertragen?")}</h3>
        <p>{t("Nein. Anonymat verarbeitet deine Eingaben auf deinem Gerät und sendet sie nicht an den Server. Erst wenn du einen Text selbst an einen anderen Dienst weitergibst, verlässt er diesen geschützten Bereich.")}</p>
      </section>
      <section>
        <h3>{t("Wird etwas gespeichert?")}</h3>
        <p>{t("Dein aktueller Text und die Zuordnungen zu Platzhaltern werden nicht dauerhaft gespeichert. Mit deiner Zustimmung speichert das lokale Gedächtnis einzelne bestätigte Originalbegriffe im Browser und pseudonymisiert sie bei neuen Texten automatisch. Diese Begriffe kannst du jederzeit löschen.")}</p>
      </section>
      <section>
        <h3>{t("Warum heißt es Anonymat, obwohl nur pseudonymisiert wird?")}</h3>
        <p>{t("„Anonymat“ ist der kurze Programmname, keine Garantie für Anonymität. Das Programm pseudonymisiert: Es ersetzt oder verändert direkte Angaben wie Namen und Daten. Auch neue Namen und Orte sind nur Ersatzwerte – durch verbleibende Informationen oder Zusammenhänge können Personen weiterhin erkennbar sein. Eine echte Anonymisierung erfordert, dass eine Identifizierung praktisch nicht mehr möglich ist.")}</p>
      </section>
      <section>
        <h3>{t("Kann ich mich auf das Ergebnis verlassen?")}</h3>
        <p>{t("Nein, nicht ohne eigene Prüfung. Anonymat kann Angaben übersehen, Vorschläge unbestätigt lassen oder Zusammenhänge übersehen, durch die Personen erkennbar bleiben. Das Programm ist nur ein Hilfsmittel zur Pseudonymisierung. Du bist selbst dafür verantwortlich, den gesamten Text zu prüfen, bevor du ihn weitergibst.")}</p>
      </section>
    </div>
  </dialog>

  <dialog class="settings-dialog" bind:this={settingsDialog} aria-labelledby="settings-title">
    <div class="settings-header">
      <div>
        <h2 id="settings-title">{t("Einstellungen")}</h2>
        <p>{t("Erkennung, Datumsangaben und Rückübersetzung")}</p>
      </div>
      <form method="dialog">
        <button type="submit" class="settings-close" aria-label={t("Einstellungen schließen")}>×</button>
      </form>
    </div>
    <div class="settings-body">
      <section class="settings-section" aria-labelledby="settings-language">
        <h3 id="settings-language">{t('Sprache')}</h3>
        <div class="settings-field">
          <label for="ui-language">{t('Benutzerschnittstelle')}</label>
          <select id="ui-language" value={languagePreference}
            onchange={event=>setLanguagePreference(event.currentTarget.value as LanguagePreference)}>
            <option value="auto">{browserLanguage==='de'?'🇩🇪':'🇬🇧'} {t(browserLanguage==='de'?'Automatisch (Deutsch)':'Automatisch (Englisch)')}</option>
            <option value="de">🇩🇪 Deutsch</option>
            <option value="en">🇬🇧 English</option>
          </select>
        </div>
      </section>
      <section class="settings-section" aria-labelledby="settings-replacement">
        <h3 id="settings-replacement">{t("Ersetzungen")}</h3>
        <div class="settings-field">
          <label for="replacement-default">{t("Standard für Namen und Orte")}</label>
          <select id="replacement-default" value={replacementDefault}
            onchange={event=>changeReplacementDefault(event.currentTarget.value as 'token'|'synthetic')}>
            <option value="token">{t("Platzhalter, z. B. [PERSON_001]")}</option>
            <option value="synthetic">{t("Pseudonyme, z. B. andere Namen oder Orte")}</option>
          </select>
          <p>{t("Gilt für Personen, Vor- und Nachnamen, Straßen, Adressen und Orte. Andere Angaben bleiben Platzhalter. Einzelne Fundstellen können abweichend eingestellt werden.")}</p>
        </div>
      </section>
      <section class="settings-section" aria-labelledby="settings-ai">
        <h3 id="settings-ai">{t("KI-Hinweis")}</h3>
        <label class="settings-toggle">
          <input type="checkbox" checked={includeAIInstructions} disabled={!aiPreferenceReady||aiPreferenceSaving} onchange={event=>void changeAIInstructions(event.currentTarget.checked)}/>
          <span><strong>{t("KI-Hinweise beim Kopieren hinzufügen")}</strong><small>{t("Ergänzt vor dem Text passende Hinweise für die KI, abhängig von den verwendeten Ersetzungen und Markierungen. Standardmäßig aus.")}</small></span>
        </label>
        {#if aiPreferenceSaving}<p class="settings-note" role="status">{t("Wird gespeichert…")}</p>{/if}
        {#if aiPreferenceStorageError}
          <p class="settings-note" role="status">{t("Diese Einstellung konnte nicht zuverlässig dauerhaft gespeichert werden. Sie bleibt im aktuellen Fenster aktiv.")}</p>
        {/if}
        {#if includeAIInstructions}
          <details class="settings-details">
            <summary>{t("KI-Anweisung anzeigen")}</summary>
            <p lang="en" style="white-space:pre-wrap">{buildAIInstructions(instructionModes(presented),markerStyle)}</p>
          </details>
        {/if}
      </section>
      <section class="settings-section" aria-labelledby="settings-dates">
        <h3 id="settings-dates">{t("Datumsangaben")}</h3>
        <label class="settings-toggle">
          <input type="checkbox" bind:checked={dateShiftEnabled}/>
          <span><strong>{t("Kalenderdaten verschieben")}</strong><small>{t("Standardmäßig werden erkannte Datumsangaben durch Platzhalter wie [DATE_001] ersetzt.")}</small></span>
        </label>
        <details class="settings-details">
          <summary>{t("Wie funktioniert die Datumsverschiebung?")}</summary>
          <p>{t("Vollständige Kalenderdaten werden im selben Text um dieselbe Zahl von Tagen vor- oder zurückverschoben. Dadurch bleibt der Abstand zwischen ihnen erhalten. Bei einer Verschiebung um 14 Tage wird zum Beispiel aus dem 1. März der 15. März und aus dem 8. März der 22. März.")}</p>
          <p>{t("Du kannst die Verschiebung für alle Datumsangaben im aktuellen Text einschalten oder im Menü eines einzelnen Treffers wählen. Unvollständige Angaben, die sich nicht eindeutig verschieben lassen, werden durch Platzhalter ersetzt.")}</p>
          <p>{t("Die verschobenen Daten können weiterhin Rückschlüsse ermöglichen, wenn ein Originaldatum bekannt ist. Verwende Platzhalter, wenn die Zeitabstände nicht benötigt werden.")}</p>
        </details>
        {#if dateShiftEnabled || hasDateOverride}
          <div class="settings-field">
            <label for="date-shift-mode">{t("Verschiebung")}</label>
            <select id="date-shift-mode" value={dateOffsetMode}
              onchange={event => {
                dateOffsetMode = event.currentTarget.value as 'random'|'manual';
                if (dateOffsetMode === 'random') dateOffset = randomDateOffset();
              }}>
              <option value="random">{t("Zufällig (empfohlen)")}</option>
              <option value="manual">{t("Manuell festlegen")}</option>
            </select>
            {#if dateOffsetMode === 'manual'}
              <div class="settings-offset-row">
                <label for="date-offset">{t("Tage")}</label>
                <input id="date-offset" type="number" min="-3650" max="3650" step="1" bind:value={dateOffset}/>
              </div>
              {#if !Number.isSafeInteger(dateOffset) || dateOffset === 0 || Math.abs(dateOffset) > 3650}
                <p class="settings-error">{t("Eine ganze Zahl von −3650 bis +3650, ausgenommen 0, eingeben.")}</p>
              {/if}
            {:else}
              <div class="settings-random-row">
                <p>{t("Der genaue Wert bleibt verborgen. Für einen neuen Text wird er automatisch neu gewählt. Datumsangaben ohne Jahr erhalten intern ein festes Kalenderjahr.")}</p>
                <button type="button" class="secondary-button" onclick={() => dateOffset = randomDateOffset()}>{t("Neuen Zufallswert wählen")}</button>
              </div>
            {/if}
          </div>
        {/if}
        <div class="settings-field">
          <label for="source-date-order">{t("Datumsformat für englischsprachige Texte")}</label>
          <select id="source-date-order" value={numericOrder} onchange={event=>changeNumericOrder(event.currentTarget.value)}>
            <option value="locale">{t("Europäisch / britisch (TT/MM/JJJJ)")}</option>
            <option value="locale-us">{t("Amerikanisch (MM/TT/JJJJ)")}</option>
          </select>
          <p>{t("Andere und nicht eindeutig englische Texte verwenden Tag/Monat/Jahr. Bekannte verschobene Daten und eindeutige Kalendertage haben Vorrang. Die Einstellung gilt für Original und KI-Antwort.")}</p>
        </div>
      </section>

      <section class="settings-section" aria-labelledby="settings-detection">
        <h3 id="settings-detection">{t("Automatische Erkennung")}</h3>
        <div class="detection-category-grid">
          {#each detectionKinds as kind}
            <label class="detection-category-option">
              <input type="checkbox" checked={enabledKinds[kind]!==false}
                onchange={event=>changeDetectionKind(kind,event.currentTarget.checked)}/>
              <span>{t(KIND_LABELS[kind])}</span>
            </label>
          {/each}
        </div>
        <p class="settings-note">{t("Das Ausschalten verhindert die automatische Erkennung in dieser Kategorie. Manuelle Markierungen bleiben möglich.")}</p>
        <label class="selection-mode-control">
          {t("Ganze Zahlen bis einschließlich (Betrag) beibehalten")}
          <input type="number" min="9" max="999999" step="1" value={enabledKinds.smallIntegerLimit??9}
            onchange={event=>{const value=validSmallIntegerLimit(event.currentTarget.valueAsNumber);event.currentTarget.value=String(value);changeSmallIntegerLimit(value);}}/>
        </label>
        <p class="settings-note">{t("Gilt für automatisch erkannte ganze Zahlen ohne Trennzeichen. Dezimalzahlen, gruppierte Zahlen und andere Kategorien bleiben unverändert.")}</p>
        <details class="settings-details">
          <summary>{t("Lexika und Quellen")}</summary>
          <p>{#if lexiconCounts}
            {lexiconCounts.first.toLocaleString(language==='de'?'de-DE':'en-US')} {t('Vornamen')} ·
            {lexiconCounts.last.toLocaleString(language==='de'?'de-DE':'en-US')} {t('Nachnamen')} ·
            {lexiconCounts.streets.toLocaleString(language==='de'?'de-DE':'en-US')} {t('Straßen')} ·
            {lexiconCounts.cities.toLocaleString(language==='de'?'de-DE':'en-US')} {t('Orte (davon')} {lexiconCounts.cityHomonyms.toLocaleString(language==='de'?'de-DE':'en-US')} {t('mehrdeutige Namen).')}
          {:else}
            {t('Die Größenangaben der Lexika erscheinen nach der ersten Analyse.')}
          {/if}</p>
          <p>{t("GeoNames (CC BY 4.0), Universal Dependencies German-GSD (CC BY-SA 4.0), Onomaverse (CC BY 4.0), OpenStreetMap / OpenPLZ (ODbL 1.0). Alle Daten sind offline eingebettet.")}</p>
          {#if lastScanMs !== null}<p>{t('Letzter vollständiger Scan:')} {lastScanMs.toFixed(0)} ms.</p>{/if}
        </details>
      </section>

      <section class="settings-section" aria-labelledby="settings-learning">
        <h3 id="settings-learning">{t("Gelernte Ersetzungen")}</h3>
        <label class="settings-toggle">
          <input type="checkbox" checked={consentState==='on'} disabled={!memoryStartupReady||learningBusy} onchange={event=>{void enableMemory(event.currentTarget.checked);}} />
          <span><strong>{t("Manuelle Ersetzungen merken")}</strong><small>{t("Dauerhaft gemerkte Begriffe werden künftig automatisch pseudonymisiert. Die Originalbegriffe bleiben lokal im Browserprofil gespeichert.")}</small></span>
        </label>
        {#if consentState==='on'}
          <p class="settings-note">{t("Nur Begriffe mit aktivierter Option „Dauerhaft merken“ werden neu gespeichert.")}</p>
          {#if memoryLoadState==='loading'}<p role="status">{t("Gespeicherte Begriffe werden geladen…")}</p>{/if}
          {#if memoryLoadState==='error'}
            <div class="inline-warning" role="alert">{t("Gespeicherte Begriffe konnten nicht geladen werden. Bitte erneut versuchen.")}</div>
            <button type="button" class="secondary-button" onclick={()=>void reloadLearnedRules()}>{t("Erneut laden")}</button>
          {/if}
          <p class="settings-note">{t(persistenceStatus==='granted'?"Der Browser hat persistenten Speicher gewährt.":persistenceStatus==='unavailable'?"Persistenter Speicherschutz ist in diesem Browser nicht verfügbar.":persistenceStatus==='not-granted'?"Der Browser kann gespeicherte Daten automatisch löschen.":"Der Schutz des lokalen Speichers ist noch nicht geprüft.")}</p>
          {#if persistenceStatus!=='granted'}<button type="button" class="secondary-button" onclick={()=>void requestPersistentStorage()}>{t("Persistenten Speicher anfragen")}</button>{/if}
          <p class="settings-note">{learnedRules.length} {learnedRules.length===1?t('gespeicherter Begriff. Er wird in zukünftigen Texten automatisch pseudonymisiert.'):t('gespeicherte Begriffe. Sie werden in zukünftigen Texten automatisch pseudonymisiert.')}</p>
          {#if learnedRules.length}
            <div class="learned-list">
              {#each learnedRules as rule (rule.key)}
                <div class="learned-row">
                  <strong title={rule.term}>{rule.term}</strong>
                  <select aria-label={t('Kategorie für ')+rule.term} value={rule.kind}
                    onchange={event=>updateLearned(rule,{kind:event.currentTarget.value as Kind})}>
                    {#each kinds as kind}<option value={kind}>{t(KIND_LABELS[kind])}</option>{/each}
                  </select>
                  <button type="button" class="secondary-button" aria-label={t('Gelernten Begriff ')+rule.term+t(' löschen')} onclick={()=>forgetLearned(rule.key)}>{t("Löschen")}</button>
                </div>
              {/each}
            </div>
            <button type="button" class="secondary-button" onclick={clearMemory}>{t("Alle gelernten Regeln löschen")}</button>
          {/if}
        {:else}
          <p class="settings-note">{t("Das Gedächtnis ist deaktiviert. Der aktuelle Text wird trotzdem wie bisher im Arbeitsspeicher verarbeitet.")}</p>
        {/if}
      </section>


    </div>
    <div class="settings-footer">
      <span>{t("Änderungen werden direkt lokal übernommen.")}</span>
      <form method="dialog"><button type="submit" class="primary-button">{t("Schließen")}</button></form>
    </div>
  </dialog>

  {#if quickAction && selectedRange.to > selectedRange.from && !menu}
    <div class={'selection-popover'+(selectionHits.length>=1?' selection-popover--bulk':'')} style={'left:' + quickAction.x + 'px;top:' + quickAction.y + 'px'}
      onpointerdown={(event) => { if (!(event.target instanceof Element && event.target.closest('select,input,label'))) event.preventDefault(); }}
      role="dialog" tabindex="-1" aria-label={t("Textauswahl pseudonymisieren")}>
      <div class="selection-popover-heading">
        <strong>{selectionHits.length>=1 ? selectionHits.length+' '+t("Fundstellen in Auswahl") : t("Auswahl pseudonymisieren")}</strong>
        <button class="popover-close" type="button" aria-label={t("Auswahlmenü schließen")} onclick={() => quickAction = null}>×</button>
      </div>
      {#if selectionHits.length>=1}
        <div class="selection-bulk-list" aria-label={t("Fundstellen im markierten Bereich")}>
          {#each selectionHits as hit (hit.id)}
            <label class="selection-bulk-item">
              <input type="checkbox" checked={!bulkDeselectedIds.includes(hit.id)}
                aria-label={t("Fundstelle auswählen: ")+hit.text}
                onchange={event=>bulkDeselectedIds=event.currentTarget.checked
                  ? bulkDeselectedIds.filter(id=>id!==hit.id)
                  : [...bulkDeselectedIds,hit.id]}/>
              <span class="selection-bulk-item-text">
                <strong title={hit.text}>{hit.text}</strong>
                <small>{t(KIND_LABELS[hit.kind])} · {pendingIds.has(hit.id)?t("Vorschlag"):activeIds.has(hit.id)?t("Wird pseudonymisiert"):t("Nicht ersetzt")}</small>
              </span>
            </label>
          {/each}
        </div>
        {#if bulkDeselectedIds.length}
          <button type="button" class="selection-bulk-select-all" onclick={()=>bulkDeselectedIds=[]}>{t("Alle auswählen")}</button>
        {/if}
        <label class="selection-mode-control">
          {t("Ersetzen durch")}
          <select aria-label={t("Ersetzung für Textauswahl")} bind:value={selectionReplacementMode}>
            <option value="default">{t("Standard")}</option>
            <option value="token">{t("Platzhalter")}</option>
            <option value="synthetic">{t("Pseudonym (Namen und Orte)")}</option>
          </select>
        </label>
        <label class="remember-selection"><input type="checkbox" aria-label={t("Dauerhaft merken")} checked={rememberSelection} disabled={!memoryStartupReady} onchange={event=>chooseRememberSelection(event.currentTarget.checked)}/><span>{t("Dauerhaft merken")}<small class="remember-explanation">{t("Originalbegriff im Browserprofil speichern; auch für spätere Texte. Aktiviert ggf. frühere Regeln.")}</small></span></label>
        <div class="selection-bulk-actions">
          <button type="button" class="selection-bulk-confirm" disabled={!bulkChosenHits.length} onclick={()=>applyBulkSelection('mask')}>{t(selectionReplacementMode==='token'?"Als Platzhalter ersetzen":"Ausgewählte pseudonymisieren")} ({bulkChosenHits.length})</button>
          <button type="button" class="selection-bulk-ignore" disabled={!bulkChosenHits.length} onclick={()=>applyBulkSelection('exclude')}>{t("Ausgewählte nicht ersetzen")}</button>
        </div>
      {/if}
      {#if selectionHits.length===0}
      <label class="remember-selection"><input type="checkbox" aria-label={t("Dauerhaft merken")} checked={rememberSelection} disabled={!memoryStartupReady} onchange={event=>chooseRememberSelection(event.currentTarget.checked)}/><span>{t("Dauerhaft merken")}<small class="remember-explanation">{t("Originalbegriff im Browserprofil speichern; auch für spätere Texte. Aktiviert ggf. frühere Regeln.")}</small></span></label>
      <label class="selection-mode-control">
        {t("Ersetzen durch")}
        <select aria-label={t("Ersetzung für Textauswahl")} bind:value={selectionReplacementMode}>
          <option value="default">{t("Standard")}</option>
          <option value="token">{t("Platzhalter")}</option>
          <option value="synthetic">{t("Pseudonym (Namen und Orte)")}</option>
        </select>
      </label>
      {/if}
      {#if selectionHits.length<=1}
      {#if selectionHits.length===1}<p class="settings-note">{t("Oder die gesamte Auswahl neu zuordnen:")}</p>{/if}
      <button class="selection-default" type="button" onclick={() => addManual('OTHER')}>
        <strong>{t("Sonstiges")}</strong><small>{t("Allgemeiner Platzhalter")}</small>
      </button>
      <div class="selection-shortcuts" aria-label={t("Häufige Kategorien")}>
        {#each quickKinds as kind}
          <button type="button" onclick={() => addManual(kind)}>{t(KIND_LABELS[kind])}</button>
        {/each}
      </div>
      <select class="selection-more" aria-label={t("Weitere Kategorien")} value=""
        onchange={(event) => { const kind = event.currentTarget.value as Kind; if (kind) addManual(kind); }}>
        <option value="" disabled>{t("Weitere Kategorien…")}</option>
        {#each extraKinds as kind}
          <option value={kind}>{t(KIND_LABELS[kind])}</option>
        {/each}
      </select>
      {/if}
    </div>
  {/if}

  {#if menu && selectedHit}
    {@const activeHit = isActive(selectedHit)}
    {@const categoryCount = pendingGroups.filter(group=>group.kind===selectedHit?.kind).length}
    <button class="hit-sheet-backdrop" type="button" aria-label={t("Bearbeitungsmenü schließen")} onclick={() => menu=null}></button>
    <div class="hit-popover" role="dialog" aria-label={t("Markierung bearbeiten")} style:left={menu.x+'px'} style:--hit-top={menu.y+'px'}>
      <div class="hit-popover-heading">
        <span class="hit-popover-title">{selectedHit.text}</span>
        <button type="button" class="hit-close" aria-label={t("Schließen")} onclick={() => menu = null}>×</button>
      </div>
      <p class="hit-status" class:hit-status-active={activeHit} class:hit-status-review={!activeHit}>
        {t(activeHit?'Wird pseudonymisiert':'Vorschlag – noch nicht pseudonymisiert')}
      </p>
      <div class="hit-section">
        <label class="hit-field">
          {t("Platzhalter-Typ")}
          <select id="hit-kind" class="menu-input" value={selectedHit.kind}
            onchange={event => changeKind(selectedHit!, event.currentTarget.value as Kind)}>
            {#each kinds as kind}
              <option value={kind}>{t(KIND_LABELS[kind])}</option>
            {/each}
          </select>
        </label>
        {#if activeHit}
          <label class="hit-field">
            {t("Ersetzen durch")}
            <select id="hit-replacement-mode" class="menu-input" value={ruleMode(selectedHit.kind,selectedHit.text)}
              onchange={event=>setRuleMode(selectedHit!.kind,selectedHit!.text,event.currentTarget.value as RuleChoice)}>
              <option value="default">{t('Standard')} ({defaultModeLabel(selectedHit.kind)})</option>
              <option value="token">{t("Platzhalter")}</option>
              {#if supportsSynthetic(selectedHit.kind)}<option value="synthetic">{t("Pseudonym")}</option>{/if}
              {#if selectedHit.kind==='DATE'}<option value="shift-date">{t("Datum verschieben")}</option>{/if}
              {#if ruleMode(selectedHit.kind,selectedHit.text)==='custom-token'}<option value="custom-token">{t("Eigener Platzhalter")}</option>{/if}
            </select>
          </label>
        {/if}
      </div>
      <div class="hit-section hit-actions">
        {#if activeHit}
          <button type="button" onclick={() => suppressOne(selectedHit!)}>{t("Nur diese Stelle nicht ersetzen")}</button>
          <button type="button" onclick={() => ignoreEverywhere(selectedHit!)}>{t("Begriff im ganzen Text nicht ersetzen")}</button>
        {:else}
          <label class="remember-selection">
            <input type="checkbox" aria-label={t("Dauerhaft merken")} checked={rememberSelection} disabled={!memoryStartupReady}
              onchange={event=>chooseRememberSelection(event.currentTarget.checked)}/>
            <span>{t("Dauerhaft merken")}<small class="remember-explanation">{t("Originalbegriff im Browserprofil speichern; auch für spätere Texte. Aktiviert ggf. frühere Regeln.")}</small></span>
          </label>
          <button type="button" class="hit-primary-action" onclick={() => restoreOne(selectedHit!)}>{t("Vorschlag übernehmen")}</button>
          <button type="button" onclick={() => ignoreEverywhere(selectedHit!)}>{t("Vorschlag verwerfen")}</button>
          {#if pendingGroups.length>1}
            <button type="button" onclick={()=>acceptAllSuggestions()}>{t("Alle offenen Vorschläge übernehmen")} ({pendingGroups.length})</button>
          {/if}
          {#if categoryCount>1}
            <button type="button" onclick={()=>acceptAllSuggestions(selectedHit!.kind)}>{t("Alle Vorschläge dieser Kategorie übernehmen")} ({categoryCount})</button>
          {/if}
        {/if}
        {#if splitFullName(selectedHit)}
          <button type="button" onclick={() => splitName(selectedHit!)}>{t('In Vorname und Nachname aufteilen')}</button>
        {/if}
        {#if manual.some(anchor => anchor.id === selectedHit?.id)}
          <button type="button" onclick={() => removeManualRule(selectedHit!)}>{t('Manuelle Erkennungsregel entfernen')}</button>
        {/if}
      </div>
      {#if activeHit || selectedLearnedRule}
        <div class="hit-section hit-actions">
          {#if selectedLearnedRule}
            <button type="button" class="hit-delete-action"
              title={t("Dauerhaft gespeicherte Regel löschen. Das Ignorieren einzelner Stellen bleibt davon unabhängig.")}
              onclick={() => {if(selectedLearnedRule)void forgetLearned(selectedLearnedRule.key);}}>
              {t("Aus Gedächtnis löschen")}
            </button>
          {:else}
            <button type="button" disabled={!memoryStartupReady}
              title={t("Originalbegriff im Browserprofil speichern; auch für spätere Texte. Aktiviert ggf. frühere Regeln.")}
              onclick={()=>{recordLearning(selectedHit!.text,selectedHit!.kind,true);menu=null;}}>
              {t("Diesen Begriff dauerhaft speichern")}
            </button>
          {/if}
        </div>
      {/if}
      {#if activeHit && selectedHit.kind==='NUMBER'}
        <div class="hit-section hit-actions">
          <label class="hit-field">
            {t("Ganze Zahlen bis einschließlich (Betrag) beibehalten")}
            <input class="menu-input" type="number" min="9" max="999999" step="1" value={enabledKinds.smallIntegerLimit??9}
              onchange={event=>changeSmallIntegerLimit(event.currentTarget.valueAsNumber)}/>
          </label>
          <button type="button" onclick={()=>{changeDetectionKind('NUMBER',false);menu=null;}}>{t("Automatische Zahlenerkennung ausschalten")}</button>
        </div>
      {/if}
    </div>
  {/if}
</div>
