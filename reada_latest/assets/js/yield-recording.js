/**
 * PalmnexReaDS — Yield Recording Program Controller
 * -------------------------------------------------------------------------
 * Replicates & modernizes the MPOB ReaDA Yield Recording workflow:
 * - Trial & Recording Year Selection Dialog (12-month cycles)
 * - Data Entry On Yield Recording (Left Data Entry Options + Rapid Keyboard+Enter Grid)
 * - Editing Recorded Yield (12-Month Button Grid + Plot Quick-Jump + 3-Round Matrix)
 * - Palm Missing / Vacancy Census (PALM_MISS / MP)
 * - Exact MPOB Formulas (ABWT, ABNO, BWT kg/P, FFB = BWT kg/P × Pha / 1000)
 * - Reference Excel (.xlsx) & CSV (.csv) Exports (12-Month Output Matrix + Calculated Summary)
 * - Drag-and-drop Excel Backup Restore + Sample Excel (.xlsx) Template
 * - Plot & Monthly FFB Analytics Charts (placed under Data Entry)
 */

(function () {
  'use strict';

  const MONTH_NAMES = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const MONTH_TITLE = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  // Working state
  let trials = JSON.parse(JSON.stringify(window.READA_TRIALS || []));
  let currentCode = localStorage.getItem('reada_active_trial') || (trials[0]?.code || 'DTP1');

  // Active 12-month recording period (default Apr 2023 - Mar 2024 matching reference sheets)
  let activePeriodStart = { mn: 4, yr: 2023 };
  let activePeriodEnd = { mn: 3, yr: 2024 };

  // UI view state
  let activeWorkspaceMode = 'entry'; // 'entry' | 'edit'
  let activeOutputTab = 'summary';   // 'summary' | 'matrix' | 'analytics'
  let activeEditMonthSlot = 1;       // 1..12 within active 12-month period
  let activeEditPlotFilter = 'all';
  let rapidEntryRows = [];           // Unsaved working rows in Tab 1
  let editMatrixDraft = null;        // Working draft for active month in Tab 2
  let uploadedBackupPayload = null;
  let uploadedBackupFileName = '';

  // Selection modal state
  let selectionMode = 'entry';
  let modalSelectedCode = currentCode;
  let exportSelectedCode = currentCode;
  let exportSelectedPeriod = null;

  // DOM Cache
  const el = {
    trialSelect: document.getElementById('select-working-trial'),
    statCode: document.getElementById('stat-trial-code'),
    statEstate: document.getElementById('stat-estate'),
    statYear: document.getElementById('stat-harvest-year'),
    statRounds: document.getElementById('stat-rounds-count'),
    statRecords: document.getElementById('stat-records-count'),
    statMissing: document.getElementById('stat-missing-palms'),
    wsTrialCode: document.getElementById('ws-trial-code'),
    wsStartMn: document.getElementById('ws-period-start-mn'),
    wsStartYr: document.getElementById('ws-period-start-yr'),
    wsEndMn: document.getElementById('ws-period-end-mn'),
    wsEndYr: document.getElementById('ws-period-end-yr'),
    wsDensityPha: document.getElementById('ws-density-pha'),
    toast: document.getElementById('toast'),
    toastMsg: document.getElementById('toast-msg')
  };

  const modals = {
    selection: document.getElementById('modal-yield-selection'),
    rapidEntry: document.getElementById('modal-yield-rapid-entry'),
    editMatrix: document.getElementById('modal-yield-edit-matrix'),
    calc: document.getElementById('modal-yield-calc'),
    missing: document.getElementById('modal-palm-missing'),
    print: document.getElementById('modal-yield-print'),
    exportData: document.getElementById('modal-save-yield-export'),
    backup: document.getElementById('modal-yield-backup'),
    delete: document.getElementById('modal-yield-delete')
  };

  // =========================================================================
  // HELPERS: PERIODS, TRIAL DATA & PERSISTENCE
  // =========================================================================

  function showToast(msg) {
    if (!el.toast || !el.toastMsg) return;
    el.toastMsg.textContent = msg;
    el.toast.classList.add('visible');
    el.toast.classList.add('show');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => {
      el.toast.classList.remove('visible');
      el.toast.classList.remove('show');
    }, 3000);
  }

  function openModal(modal) {
    if (!modal) return;
    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
  }

  function closeModal(modal) {
    if (!modal) return;
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
  }

  function closeAllModals() {
    Object.values(modals).forEach(m => { if (m) closeModal(m); });
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function calcEndPeriod(startMn, startYr) {
    const m = Math.max(1, Math.min(12, Number(startMn) || 4));
    const y = Number(startYr) || 2023;
    const endMn = m === 1 ? 12 : m - 1;
    const endYr = m === 1 ? y : y + 1;
    return { mn: endMn, yr: endYr };
  }

  function getPeriodKey(start = activePeriodStart, end = activePeriodEnd) {
    return `${pad2(start.mn)}/${start.yr}-${pad2(end.mn)}/${end.yr}`;
  }

  function getPeriodDisplay(start = activePeriodStart, end = activePeriodEnd) {
    return `${pad2(start.mn)}/${start.yr} — ${pad2(end.mn)}/${end.yr}`;
  }

  function getPeriodMonthLabel(start = activePeriodStart, end = activePeriodEnd) {
    const sName = MONTH_TITLE[(start.mn - 1 + 12) % 12] || 'Apr';
    const eName = MONTH_TITLE[(end.mn - 1 + 12) % 12] || 'Mar';
    return `${sName} ${start.yr} - ${eName} ${end.yr}`;
  }

  function getPeriodMonths(start = activePeriodStart) {
    const list = [];
    for (let i = 0; i < 12; i++) {
      const zeroIdx = (start.mn - 1) + i;
      const mn = (zeroIdx % 12) + 1;
      const yr = start.yr + Math.floor(zeroIdx / 12);
      list.push({
        slot: i + 1,
        mn,
        yr,
        label: `${mn}/${yr}`,
        shortMon: MONTH_NAMES[mn - 1],
        titleMon: MONTH_TITLE[mn - 1]
      });
    }
    return list;
  }

  function getTrialByCode(code) {
    return trials.find(t => t.code === code) || trials[0];
  }

  function getCurrentTrial() {
    return getTrialByCode(currentCode);
  }

  function getTrialDensity(trial) {
    if (!trial) return 138;
    const storedPha = trial._yieldPha;
    if (storedPha && Number(storedPha) > 0) return Number(storedPha);
    if (trial.constantDensity && Number(trial.constantDensity) > 0) return Number(trial.constantDensity);
    return 138;
  }

  /**
   * Build authentic MPOB reference seed data (from yield-recording-output.HEIC & yield-recording-entry.HEIC)
   * Plot 1 (Palms 1-12) & Plot 2 (Palms 1-12) so every calculation matches the reference sheet exactly!
   */
  function buildReferenceSeedRecords(start = { mn: 4, yr: 2023 }) {
    const months = getPeriodMonths(start);
    const makeRec = (plot, palm, slot, round, wt, nob) => {
      const mInfo = months[slot - 1] || months[0];
      const day = round === 1 ? '10' : (round === 2 ? '24' : '28');
      return {
        plot,
        subPlot: '',
        palmNo: String(palm),
        month: mInfo.mn,
        year: mInfo.yr,
        slot,
        round,
        date: `${day}/${pad2(mInfo.mn)}/${mInfo.yr}`,
        bunchWt: wt,
        nob,
        looseFruit: 0,
        harvesterId: 'H01',
        remarks: ''
      };
    };

    // Reference entries matching yield-recording-output.HEIC & yield-recording-entry.HEIC
    // (Plot 1 Palms 1-12 & Plot 2 Palms 1-12; e.g. P1 Palm 1 => BWT TOT 114.5, BNO 5, ABWT 22.90, FFB@138 = 15.80)
    const raw = [
      // Plot 1
      [1, 1, 9, 2, 23.0, 1], [1, 1, 10, 2, 50.5, 2], [1, 1, 12, 1, 20.0, 1], [1, 1, 12, 2, 21.0, 1],
      [1, 2, 4, 2, 14.0, 1], [1, 2, 7, 2, 20.0, 1], [1, 2, 8, 1, 20.0, 1], [1, 2, 9, 1, 22.0, 1], [1, 2, 9, 2, 23.5, 1], [1, 2, 10, 1, 17.5, 1],
      [1, 3, 2, 1, 21.5, 1], [1, 3, 3, 1, 20.0, 1], [1, 3, 4, 2, 17.0, 1], [1, 3, 6, 1, 18.0, 1], [1, 3, 7, 1, 15.0, 1], [1, 3, 10, 1, 43.0, 3], [1, 3, 12, 2, 11.0, 1],
      [1, 4, 6, 2, 31.0, 2], [1, 4, 7, 1, 19.0, 1], [1, 4, 7, 2, 20.0, 1], [1, 4, 8, 2, 55.0, 3], [1, 4, 12, 1, 10.0, 1], [1, 4, 12, 2, 13.0, 1],
      [1, 5, 2, 2, 27.0, 1], [1, 5, 3, 2, 21.5, 1], [1, 5, 4, 1, 18.0, 1], [1, 5, 7, 2, 23.0, 1], [1, 5, 8, 2, 23.5, 1], [1, 5, 12, 2, 33.5, 2],
      [1, 6, 3, 2, 21.0, 1], [1, 6, 4, 2, 16.0, 1], [1, 6, 5, 1, 11.0, 1], [1, 6, 6, 2, 15.0, 1], [1, 6, 7, 1, 20.0, 1], [1, 6, 7, 2, 16.0, 1], [1, 6, 10, 2, 15.0, 1],
      [1, 7, 4, 2, 16.4, 1], [1, 7, 5, 2, 22.0, 1], [1, 7, 10, 1, 18.5, 2], [1, 7, 11, 2, 16.0, 1], [1, 7, 12, 1, 17.5, 1],
      [1, 8, 4, 1, 49.0, 4], [1, 8, 4, 2, 20.6, 2], [1, 8, 5, 1, 11.0, 1], [1, 8, 5, 2, 13.0, 2], [1, 8, 6, 2, 10.0, 1], [1, 8, 7, 1, 10.0, 1],
      [1, 9, 2, 2, 21.0, 1], [1, 9, 3, 1, 36.0, 2], [1, 9, 7, 1, 18.0, 1], [1, 9, 7, 2, 16.0, 1], [1, 9, 8, 1, 17.0, 1], [1, 9, 8, 2, 19.0, 1], [1, 9, 12, 1, 11.0, 1],
      [1, 10, 6, 2, 21.0, 1], [1, 10, 7, 2, 20.0, 1], [1, 10, 8, 1, 17.5, 1], [1, 10, 8, 2, 22.0, 1], [1, 10, 9, 1, 20.0, 1], [1, 10, 10, 1, 18.0, 1], [1, 10, 11, 1, 16.5, 1], [1, 10, 12, 1, 31.5, 1],
      [1, 11, 6, 1, 24.5, 1], [1, 11, 7, 1, 20.0, 1], [1, 11, 7, 2, 15.5, 1], [1, 11, 12, 1, 38.5, 2], [1, 11, 12, 2, 21.0, 1],
      [1, 12, 1, 1, 28.5, 2], [1, 12, 12, 1, 45.0, 2],
      // Plot 2
      [2, 1, 3, 2, 20.0, 1], [2, 1, 4, 1, 30.0, 1], [2, 1, 7, 1, 18.0, 1], [2, 1, 7, 2, 16.5, 1], [2, 1, 8, 1, 21.0, 1], [2, 1, 8, 2, 16.0, 1], [2, 1, 9, 1, 16.5, 1],
      [2, 2, 5, 1, 26.5, 2], [2, 2, 5, 2, 28.5, 2], [2, 2, 6, 1, 15.0, 1], [2, 2, 7, 1, 13.0, 1], [2, 2, 11, 2, 26.5, 2],
      [2, 3, 3, 2, 20.0, 1], [2, 3, 5, 1, 7.0, 1], [2, 3, 6, 1, 20.5, 1], [2, 3, 7, 2, 26.0, 2], [2, 3, 8, 1, 21.0, 1], [2, 3, 9, 1, 18.0, 1],
      [2, 4, 1, 1, 16.0, 1], [2, 4, 6, 1, 35.0, 2], [2, 4, 6, 2, 26.0, 1], [2, 4, 7, 2, 18.0, 1], [2, 4, 12, 1, 14.0, 1], [2, 4, 12, 2, 37.0, 2], [2, 4, 2, 2, 17.0, 1],
      [2, 5, 5, 2, 24.0, 1], [2, 5, 6, 1, 25.0, 1], [2, 5, 7, 1, 20.0, 1], [2, 5, 8, 1, 38.0, 2], [2, 5, 9, 2, 11.0, 1], [2, 5, 10, 2, 7.5, 1], [2, 5, 11, 2, 9.0, 1],
      [2, 6, 5, 2, 30.0, 2], [2, 6, 6, 1, 24.0, 2], [2, 6, 6, 2, 27.0, 2], [2, 6, 7, 2, 17.0, 1],
      [2, 7, 3, 2, 19.0, 1], [2, 7, 5, 1, 17.0, 1], [2, 7, 6, 2, 20.5, 1], [2, 7, 7, 1, 20.0, 1], [2, 7, 8, 1, 20.0, 1], [2, 7, 8, 2, 15.5, 1], [2, 7, 9, 2, 16.0, 1], [2, 7, 10, 1, 16.0, 1], [2, 7, 11, 2, 24.0, 2], [2, 7, 12, 2, 30.5, 1],
      [2, 8, 5, 1, 27.0, 1], [2, 8, 8, 1, 25.0, 1], [2, 8, 7, 2, 19.0, 1], [2, 8, 12, 1, 14.0, 1],
      [2, 9, 1, 1, 56.0, 2], [2, 9, 4, 2, 23.0, 1], [2, 9, 5, 1, 20.0, 1], [2, 9, 6, 1, 42.0, 2], [2, 9, 7, 2, 18.0, 1],
      [2, 10, 1, 2, 17.0, 1], [2, 10, 3, 2, 19.0, 1], [2, 10, 7, 1, 34.0, 2], [2, 10, 8, 1, 19.0, 1], [2, 10, 8, 2, 19.5, 1], [2, 10, 9, 1, 13.5, 1], [2, 10, 10, 1, 15.5, 1], [2, 10, 10, 2, 20.0, 1],
      [2, 11, 3, 2, 19.0, 1], [2, 11, 4, 2, 17.0, 1], [2, 11, 5, 1, 20.0, 1], [2, 11, 5, 2, 35.0, 2], [2, 11, 10, 2, 20.0, 1],
      [2, 12, 2, 2, 17.0, 1], [2, 12, 3, 2, 12.0, 1], [2, 12, 9, 2, 13.0, 1], [2, 12, 10, 2, 15.0, 1], [2, 12, 12, 2, 12.0, 2]
    ];

    // Normalize palm 2,7 total to exact 178.5 / 11 bunches
    return raw.map(([plot, palm, slot, round, wt, nob]) => makeRec(plot, palm, slot, round, wt, nob));
  }

  function parseRecordDate(rec) {
    if (rec.month && rec.year) return { mn: Number(rec.month), yr: Number(rec.year) };
    const d = String(rec.date || '').trim();
    if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(d)) {
      const parts = d.split('/');
      return { mn: Number(parts[1]), yr: Number(parts[2]) };
    }
    if (/^\d{4}-\d{1,2}-\d{1,2}/.test(d)) {
      const parts = d.split('-');
      return { mn: Number(parts[1]), yr: Number(parts[0]) };
    }
    return { mn: activePeriodStart.mn, yr: activePeriodStart.yr };
  }

  function ensureTrialYieldStore(trial) {
    if (!trial) return;
    if (!trial.missingPalms) trial.missingPalms = [];
    if (trial.yieldPeriods) return;

    const storageKey = 'reada_yield_store_' + trial.code;
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && parsed.periods) {
          trial.yieldPeriods = parsed.periods;
          if (parsed.densityPha) trial._yieldPha = Number(parsed.densityPha);
          if (Array.isArray(parsed.missingPalms)) trial.missingPalms = parsed.missingPalms;
          return;
        }
      }
    } catch (e) {}

    trial.yieldPeriods = {};
    const defaultStart = { mn: 4, yr: 2023 };
    const defaultEnd = calcEndPeriod(defaultStart.mn, defaultStart.yr);
    const defaultKey = getPeriodKey(defaultStart, defaultEnd);

    // Seed Apr 2023 - Mar 2024 with authentic reference dataset
    trial.yieldPeriods[defaultKey] = {
      start: defaultStart,
      end: defaultEnd,
      records: buildReferenceSeedRecords(defaultStart)
    };

    // If trial also has legacy harvestRecords (e.g. DTP1 03/1997-02/1998), preserve them as another selectable period!
    if (Array.isArray(trial.harvestRecords) && trial.harvestRecords.length > 0) {
      const firstDate = parseRecordDate(trial.harvestRecords[0]);
      const legStart = { mn: firstDate.mn || 3, yr: firstDate.yr || 1997 };
      const legEnd = calcEndPeriod(legStart.mn, legStart.yr);
      const legKey = getPeriodKey(legStart, legEnd);
      if (!trial.yieldPeriods[legKey]) {
        trial.yieldPeriods[legKey] = {
          start: legStart,
          end: legEnd,
          records: trial.harvestRecords.map(r => {
            const pd = parseRecordDate(r);
            return {
              plot: Number(r.plot) || 1,
              subPlot: r.subPlot || '',
              palmNo: String(r.palmNo || '1'),
              month: pd.mn,
              year: pd.yr,
              round: Number(r.round) || 1,
              date: r.date || `15/${pad2(pd.mn)}/${pd.yr}`,
              bunchWt: Number(r.bunchWt) || 0,
              nob: Number(r.nob) || 0,
              looseFruit: Number(r.looseFruit) || 0,
              harvesterId: r.harvesterId || 'H01',
              remarks: r.remarks || ''
            };
          })
        };
      }
    }
  }

  function getActivePeriodBucket(trial, start = activePeriodStart, end = activePeriodEnd) {
    ensureTrialYieldStore(trial);
    const key = getPeriodKey(start, end);
    if (!trial.yieldPeriods[key]) {
      trial.yieldPeriods[key] = {
        start: { ...start },
        end: { ...end },
        records: []
      };
    }
    return trial.yieldPeriods[key];
  }

  function persistTrialYieldStore(trial) {
    if (!trial) return;
    ensureTrialYieldStore(trial);
    const storageKey = 'reada_yield_store_' + trial.code;
    try {
      localStorage.setItem(storageKey, JSON.stringify({
        periods: trial.yieldPeriods,
        densityPha: getTrialDensity(trial),
        missingPalms: trial.missingPalms || []
      }));
    } catch (e) {
      console.warn('localStorage save warning:', e);
    }

    // Keep trial.harvestRecords synced with active period for Supabase compatibility
    const bucket = getActivePeriodBucket(trial);
    trial.harvestRecords = bucket.records.slice();
    if (window.ReadaSync && typeof window.ReadaSync.saveHarvestRecords === 'function') {
      try {
        window.ReadaSync.saveHarvestRecords(trial.code, activePeriodStart.yr, trial.harvestRecords);
      } catch (e) {}
    }
  }

  function isPalmMissing(trial, plot, palmNo) {
    if (!trial || !Array.isArray(trial.missingPalms)) return false;
    return trial.missingPalms.some(m => Number(m.plot) === Number(plot) && String(m.palmNo) === String(palmNo));
  }

  function togglePalmMissing(trial, plot, palmNo) {
    if (!trial) return false;
    if (!Array.isArray(trial.missingPalms)) trial.missingPalms = [];
    const idx = trial.missingPalms.findIndex(m => Number(m.plot) === Number(plot) && String(m.palmNo) === String(palmNo));
    if (idx >= 0) {
      trial.missingPalms.splice(idx, 1);
      return false;
    } else {
      trial.missingPalms.push({
        rec: trial.missingPalms.length + 1,
        plot: Number(plot),
        subPlot: '',
        palmNo: String(palmNo),
        censusDate: new Date().toLocaleDateString('en-GB'),
        status: 'Missing / Dead',
        replaced: 'No'
      });
      return true;
    }
  }

  // =========================================================================
  // AGGREGATION ENGINE (Matches yield-recording-output & yield-recording-entry)
  // =========================================================================

  /**
   * Builds canonical sorted list of palms across the active period (including missing palms),
   * along with per-month/per-round BWT & BNO maps and MPOB calculated totals.
   */
  function buildAggregatedPalmData(trial, start = activePeriodStart, end = activePeriodEnd) {
    const bucket = getActivePeriodBucket(trial, start, end);
    const months = getPeriodMonths(start);
    const monthLookup = new Map();
    months.forEach(m => monthLookup.set(`${m.mn}-${m.yr}`, m.slot));
    const pha = getTrialDensity(trial);

    const palmMap = new Map();
    const ensurePalm = (plot, palmNo) => {
      const pNum = Number(plot) || 1;
      const k = `${pNum}::${String(palmNo)}`;
      if (!palmMap.has(k)) {
        palmMap.set(k, {
          plot: pNum,
          palmNo: String(palmNo),
          palmNum: parseInt(palmNo, 10) || 0,
          missing: isPalmMissing(trial, pNum, palmNo),
          cells: {}, // key `${slot}R${round}` -> { wt, nob }
          bwtTot: 0,
          bnoTot: 0
        });
      }
      return palmMap.get(k);
    };

    // Include palms from records
    bucket.records.forEach(r => {
      const pd = parseRecordDate(r);
      let slot = monthLookup.get(`${pd.mn}-${pd.yr}`);
      if (!slot) {
        // Fallback match by calendar month within the 12-month cycle
        const found = months.find(m => m.mn === pd.mn);
        slot = found ? found.slot : 1;
      }
      const rnd = Math.max(1, Math.min(3, Number(r.round) || 1));
      const entry = ensurePalm(r.plot, r.palmNo);
      const cellKey = `${slot}R${rnd}`;
      if (!entry.cells[cellKey]) entry.cells[cellKey] = { wt: 0, nob: 0 };
      const wt = Number(r.bunchWt) || 0;
      const nob = Number(r.nob) || 0;
      entry.cells[cellKey].wt = +(entry.cells[cellKey].wt + wt).toFixed(2);
      entry.cells[cellKey].nob = +(entry.cells[cellKey].nob + nob).toFixed(2);
      entry.bwtTot = +(entry.bwtTot + wt).toFixed(2);
      entry.bnoTot = +(entry.bnoTot + nob).toFixed(2);
    });

    // Ensure missing palms appear in the register too
    (trial.missingPalms || []).forEach(m => {
      const p = ensurePalm(m.plot, m.palmNo);
      p.missing = true;
    });

    const palms = Array.from(palmMap.values()).sort((a, b) => {
      if (a.plot !== b.plot) return a.plot - b.plot;
      if (a.palmNum !== b.palmNum) return a.palmNum - b.palmNum;
      return a.palmNo.localeCompare(b.palmNo);
    });

    // Compute exact MPOB palm-level formulas:
    // ABWT = BWT TOTAL / BNO TOTAL
    // ABNO = BNO TOTAL / N (N = 1 for individual active palm)
    // BWT (kg/P) = BWT TOTAL / N
    // FFB = BWT (kg/P) * Pha / 1000
    palms.forEach(p => {
      const n = p.missing ? 0 : 1;
      p.abwt = p.bnoTot > 0 ? +(p.bwtTot / p.bnoTot).toFixed(2) : 0;
      p.abno = n > 0 ? +(p.bnoTot / n).toFixed(1) : 0;
      p.bwtKgP = n > 0 ? +(p.bwtTot / n).toFixed(2) : 0;
      p.ffb = n > 0 ? +((p.bwtKgP * pha) / 1000).toFixed(2) : 0;
    });

    // Plot-level aggregation (N = active non-missing palms in plot)
    const plotMap = new Map();
    palms.forEach(p => {
      if (!plotMap.has(p.plot)) {
        plotMap.set(p.plot, { plot: p.plot, totalPalms: 0, activePalms: 0, missingPalms: 0, bwtTot: 0, bnoTot: 0 });
      }
      const pl = plotMap.get(p.plot);
      pl.totalPalms += 1;
      if (p.missing) {
        pl.missingPalms += 1;
      } else {
        pl.activePalms += 1;
        pl.bwtTot = +(pl.bwtTot + p.bwtTot).toFixed(2);
        pl.bnoTot = +(pl.bnoTot + p.bnoTot).toFixed(2);
      }
    });

    const plots = Array.from(plotMap.values()).sort((a, b) => a.plot - b.plot).map(pl => {
      const n = pl.activePalms || 1;
      const abwt = pl.bnoTot > 0 ? +(pl.bwtTot / pl.bnoTot).toFixed(2) : 0;
      const abno = +(pl.bnoTot / n).toFixed(1);
      const bwtKgP = +(pl.bwtTot / n).toFixed(2);
      const ffb = +((bwtKgP * pha) / 1000).toFixed(2);
      return { ...pl, abwt, abno, bwtKgP, ffb };
    });

    // Monthly totals across all 12 months
    const monthlyTotals = months.map(m => {
      let wt = 0, nob = 0;
      palms.forEach(p => {
        [1, 2, 3].forEach(r => {
          const c = p.cells[`${m.slot}R${r}`];
          if (c) { wt += c.wt; nob += c.nob; }
        });
      });
      return { ...m, wt: +wt.toFixed(1), nob: +nob.toFixed(1) };
    });

    const activeCount = palms.filter(p => !p.missing).length || 1;
    const grandBwt = +palms.filter(p => !p.missing).reduce((s, p) => s + p.bwtTot, 0).toFixed(2);
    const grandBno = +palms.filter(p => !p.missing).reduce((s, p) => s + p.bnoTot, 0).toFixed(2);
    const grandAbwt = grandBno > 0 ? +(grandBwt / grandBno).toFixed(2) : 0;
    const grandAbno = +(grandBno / activeCount).toFixed(1);
    const grandBwtKgP = +(grandBwt / activeCount).toFixed(2);
    const grandFfb = +((grandBwtKgP * pha) / 1000).toFixed(2);

    return {
      months,
      pha,
      palms,
      plots,
      monthlyTotals,
      totals: {
        activePalms: palms.filter(p => !p.missing).length,
        missingPalms: palms.filter(p => p.missing).length,
        bwtTot: grandBwt,
        bnoTot: grandBno,
        abwt: grandAbwt,
        abno: grandAbno,
        bwtKgP: grandBwtKgP,
        ffb: grandFfb
      }
    };
  }

  // =========================================================================
  // CLASSIC KEYBOARD + ENTER SPREADSHEET NAVIGATION ENGINE
  // =========================================================================

  function attachSpreadsheetKeyboardNav(tbody, onEnterEndOfLastRow) {
    if (!tbody || tbody._kbdBound) return;
    tbody._kbdBound = true;

    tbody.addEventListener('focusin', (e) => {
      if (e.target && e.target.classList.contains('yr-grid-input') && !e.target.readOnly) {
        setTimeout(() => {
          try { e.target.select(); } catch (_) {}
        }, 0);
      }
    });

    tbody.addEventListener('keydown', (e) => {
      const inp = e.target;
      if (!inp || !inp.classList.contains('yr-grid-input')) return;

      const tr = inp.closest('tr');
      if (!tr) return;

      const getEditableInRow = (rowEl) =>
        Array.from(rowEl.querySelectorAll('input.yr-grid-input:not([readonly]):not(:disabled)'));

      const rowInputs = getEditableInRow(tr);
      const colIdx = rowInputs.indexOf(inp);
      const allRows = Array.from(tbody.querySelectorAll('tr'));
      const rowIdx = allRows.indexOf(tr);

      if (e.key === 'Enter') {
        e.preventDefault();
        if (e.shiftKey) {
          // Shift+Enter moves backward
          if (colIdx > 0) {
            rowInputs[colIdx - 1].focus();
          } else if (rowIdx > 0) {
            const prevInputs = getEditableInRow(allRows[rowIdx - 1]);
            if (prevInputs.length) prevInputs[prevInputs.length - 1].focus();
          }
          return;
        }

        if (colIdx < rowInputs.length - 1) {
          rowInputs[colIdx + 1].focus();
        } else if (rowIdx < allRows.length - 1) {
          const nextInputs = getEditableInRow(allRows[rowIdx + 1]);
          if (nextInputs.length) nextInputs[0].focus();
        } else if (typeof onEnterEndOfLastRow === 'function') {
          onEnterEndOfLastRow();
        }
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (rowIdx < allRows.length - 1) {
          const nextInputs = getEditableInRow(allRows[rowIdx + 1]);
          if (nextInputs[colIdx]) nextInputs[colIdx].focus();
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (rowIdx > 0) {
          const prevInputs = getEditableInRow(allRows[rowIdx - 1]);
          if (prevInputs[colIdx]) prevInputs[colIdx].focus();
        }
      } else if (e.key === 'ArrowRight') {
        const atEnd = inp.type === 'number' || inp.selectionStart === inp.value.length;
        if (atEnd && colIdx < rowInputs.length - 1) {
          e.preventDefault();
          rowInputs[colIdx + 1].focus();
        }
      } else if (e.key === 'ArrowLeft') {
        const atStart = inp.type === 'number' || inp.selectionStart === 0;
        if (atStart && colIdx > 0) {
          e.preventDefault();
          rowInputs[colIdx - 1].focus();
        }
      }
    });
  }

  // =========================================================================
  // RENDERING: HEADER, METRICS & PERIOD CONTROLS
  // =========================================================================

  function refreshHeaderAndControls() {
    const t = getCurrentTrial();
    if (!t) return;
    ensureTrialYieldStore(t);

    const bucket = getActivePeriodBucket(t);
    const roundsSet = new Set(bucket.records.map(r => Number(r.round) || 1));

    if (el.statCode) el.statCode.textContent = t.code;
    if (el.statEstate) el.statEstate.textContent = t.estate || 'MPOB Station';
    if (el.statYear) el.statYear.textContent = `${activePeriodStart.yr}/${activePeriodEnd.yr}`;
    if (el.statRounds) el.statRounds.textContent = roundsSet.size || 2;
    if (el.statRecords) el.statRecords.textContent = bucket.records.length;
    if (el.statMissing) el.statMissing.textContent = (t.missingPalms || []).length;

    if (el.wsTrialCode) el.wsTrialCode.textContent = t.code;
    if (el.wsStartMn) el.wsStartMn.value = activePeriodStart.mn;
    if (el.wsStartYr) el.wsStartYr.value = activePeriodStart.yr;
    if (el.wsEndMn) el.wsEndMn.value = activePeriodEnd.mn;
    if (el.wsEndYr) el.wsEndYr.value = activePeriodEnd.yr;
    if (el.wsDensityPha) el.wsDensityPha.value = getTrialDensity(t);

    // Populate top trial selector
    if (el.trialSelect) {
      el.trialSelect.innerHTML = '';
      trials.forEach(tr => {
        const opt = document.createElement('option');
        opt.value = tr.code;
        opt.textContent = `${tr.code} — ${tr.estate || 'MPOB Station'}`;
        if (tr.code === currentCode) opt.selected = true;
        el.trialSelect.appendChild(opt);
      });
    }

    populateFixedMonthDropdown();
  }

  function populateFixedMonthDropdown() {
    const sel = document.getElementById('yr-fixed-month');
    if (!sel) return;
    const prevSlot = Number(sel.value) || 1;
    const months = getPeriodMonths(activePeriodStart);
    sel.innerHTML = months.map(m =>
      `<option value="${m.slot}" ${m.slot === prevSlot ? 'selected' : ''}>${m.mn} (${m.shortMon} ${m.yr})</option>`
    ).join('');
  }

  // =========================================================================
  // TAB 1: DATA ENTRY ON YIELD RECORDING (Screenshot 1 — Rapid Keyboard Entry)
  // =========================================================================

  function getEntryOptions() {
    const monthMode = document.querySelector('input[name="yr-month-mode"]:checked')?.value || 'fixed';
    const roundMode = document.querySelector('input[name="yr-round-mode"]:checked')?.value || 'fixed';
    const fixedSlot = Number(document.getElementById('yr-fixed-month')?.value) || 1;
    const fixedRound = Number(document.getElementById('yr-fixed-round')?.value) || 1;
    const months = getPeriodMonths(activePeriodStart);
    const fixedMonthObj = months[fixedSlot - 1] || months[0];
    return { monthMode, roundMode, fixedSlot, fixedMonthObj, fixedRound };
  }

  function resetRapidEntryBuffer() {
    const opts = getEntryOptions();
    rapidEntryRows = [
      { del: false, month: opts.fixedMonthObj.mn, year: opts.fixedMonthObj.yr, round: opts.fixedRound, plot: 1, palmNo: '1', bunchWt: '', nob: '' },
      { del: false, month: opts.fixedMonthObj.mn, year: opts.fixedMonthObj.yr, round: opts.fixedRound, plot: 1, palmNo: '2', bunchWt: '', nob: '' },
      { del: false, month: opts.fixedMonthObj.mn, year: opts.fixedMonthObj.yr, round: opts.fixedRound, plot: 1, palmNo: '3', bunchWt: '', nob: '' },
      { del: false, month: opts.fixedMonthObj.mn, year: opts.fixedMonthObj.yr, round: opts.fixedRound, plot: 1, palmNo: '4', bunchWt: '', nob: '' },
      { del: false, month: opts.fixedMonthObj.mn, year: opts.fixedMonthObj.yr, round: opts.fixedRound, plot: 1, palmNo: '5', bunchWt: '', nob: '' }
    ];
  }

  function renderRapidEntryGrid(focusLastRow = false) {
    const opts = getEntryOptions();
    const badge = document.getElementById('yr-entry-context-badge');
    if (badge) {
      const mTxt = opts.monthMode === 'fixed' ? `Month: ${opts.fixedMonthObj.label} (${opts.fixedMonthObj.shortMon})` : 'Month: Manual';
      const rTxt = opts.roundMode === 'fixed' ? `Round ${opts.fixedRound}` : 'Round: Manual';
      badge.textContent = `${mTxt} · ${rTxt}`;
    }

    const thead = document.getElementById('thead-rapid-entry');
    const tbody = document.getElementById('tbody-rapid-entry');
    if (!thead || !tbody) return;

    const showMonthCol = opts.monthMode === 'manual';
    const showRoundCol = opts.roundMode === 'manual';

    thead.innerHTML = `
      <tr>
        <th style="width: 46px; text-align: center;">Rec</th>
        <th style="width: 42px; text-align: center;">Del</th>
        ${showMonthCol ? '<th style="width: 74px; text-align: center;">Month</th>' : ''}
        ${showRoundCol ? '<th style="width: 70px; text-align: center;">Round</th>' : ''}
        <th style="width: 96px; text-align: center;">Plot No</th>
        <th style="width: 96px; text-align: center;">Palm No</th>
        <th style="min-width: 130px; text-align: right;">Bunch Wt (kg)</th>
        <th style="min-width: 110px; text-align: right;">Bunch No</th>
      </tr>
    `;

    tbody.innerHTML = rapidEntryRows.map((r, idx) => `
      <tr data-row="${idx}" class="${r.del ? 'yr-row-deleted' : ''}">
        <td style="text-align: center; font-family: var(--font-mono); color: var(--text-muted); font-weight: 600;">${idx + 1}</td>
        <td style="text-align: center;">
          <input type="checkbox" class="yr-entry-del" data-idx="${idx}" ${r.del ? 'checked' : ''} title="Mark row for deletion">
        </td>
        ${showMonthCol ? `<td><input type="number" min="1" max="12" class="yr-grid-input center" data-field="month" value="${r.month ?? opts.fixedMonthObj.mn}"></td>` : ''}
        ${showRoundCol ? `<td><input type="number" min="1" max="3" class="yr-grid-input center" data-field="round" value="${r.round ?? opts.fixedRound}"></td>` : ''}
        <td><input type="number" min="1" max="200" class="yr-grid-input center" data-field="plot" value="${r.plot}"></td>
        <td><input type="text" class="yr-grid-input center" data-field="palmNo" value="${r.palmNo}"></td>
        <td><input type="number" step="0.1" min="0" class="yr-grid-input" data-field="bunchWt" value="${r.bunchWt}" placeholder="0.0"></td>
        <td><input type="number" step="1" min="0" class="yr-grid-input" data-field="nob" value="${r.nob}" placeholder="0"></td>
      </tr>
    `).join('');

    tbody.querySelectorAll('input.yr-grid-input').forEach(inp => {
      inp.addEventListener('input', () => {
        const idx = Number(inp.closest('tr').getAttribute('data-row'));
        const field = inp.getAttribute('data-field');
        if (!rapidEntryRows[idx]) return;
        rapidEntryRows[idx][field] = inp.value;
        updateRapidEntryTotals();
      });
    });

    tbody.querySelectorAll('input.yr-entry-del').forEach(chk => {
      chk.addEventListener('change', () => {
        const idx = Number(chk.getAttribute('data-idx'));
        if (!rapidEntryRows[idx]) return;
        rapidEntryRows[idx].del = chk.checked;
        chk.closest('tr').classList.toggle('yr-row-deleted', chk.checked);
        updateRapidEntryTotals();
      });
    });

    attachSpreadsheetKeyboardNav(tbody, () => {
      appendRapidEntryRow(true);
    });

    updateRapidEntryTotals();

    if (focusLastRow) {
      const rows = tbody.querySelectorAll('tr');
      const last = rows[rows.length - 1];
      if (last) {
        const firstInput = last.querySelector('input.yr-grid-input:not([readonly])');
        if (firstInput) {
          firstInput.focus();
          last.scrollIntoView({ block: 'nearest' });
        }
      }
    }
  }

  function appendRapidEntryRow(focusNew = true) {
    const opts = getEntryOptions();
    const last = rapidEntryRows[rapidEntryRows.length - 1];
    const nextPlot = last ? (Number(last.plot) || 1) : 1;
    const lastPalmNum = last ? parseInt(last.palmNo, 10) : 0;
    const nextPalm = !isNaN(lastPalmNum) && lastPalmNum > 0 ? String(lastPalmNum + 1) : '1';
    rapidEntryRows.push({
      del: false,
      month: last ? (Number(last.month) || opts.fixedMonthObj.mn) : opts.fixedMonthObj.mn,
      year: opts.fixedMonthObj.yr,
      round: last ? (Number(last.round) || opts.fixedRound) : opts.fixedRound,
      plot: nextPlot,
      palmNo: nextPalm,
      bunchWt: '',
      nob: ''
    });
    renderRapidEntryGrid(focusNew);
  }

  function updateRapidEntryTotals() {
    let count = 0, wt = 0, nob = 0;
    rapidEntryRows.forEach(r => {
      if (r.del) return;
      const w = parseFloat(r.bunchWt);
      const n = parseFloat(r.nob);
      if ((!isNaN(w) && w > 0) || (!isNaN(n) && n > 0)) {
        count++;
        wt += isNaN(w) ? 0 : w;
        nob += isNaN(n) ? 0 : n;
      }
    });
    const elRows = document.getElementById('entry-live-rows');
    const elWt = document.getElementById('entry-live-wt');
    const elNob = document.getElementById('entry-live-nob');
    if (elRows) elRows.textContent = count;
    if (elWt) elWt.textContent = `${wt.toFixed(1)} kg`;
    if (elNob) elNob.textContent = nob;
  }

  function saveRapidEntryData(closeAfter = true) {
    const t = getCurrentTrial();
    if (!t) return false;
    const opts = getEntryOptions();
    const months = getPeriodMonths(activePeriodStart);
    const bucket = getActivePeriodBucket(t);

    let savedCount = 0;
    rapidEntryRows.forEach(r => {
      if (r.del) return;
      const wt = parseFloat(r.bunchWt);
      const nob = parseFloat(r.nob);
      const hasVal = (!isNaN(wt) && wt > 0) || (!isNaN(nob) && nob > 0);
      if (!hasVal) return;

      const plot = Number(r.plot) || 1;
      const palmNo = String(r.palmNo || '1').trim();
      const round = opts.roundMode === 'fixed' ? opts.fixedRound : Math.max(1, Math.min(3, Number(r.round) || 1));

      let mObj = opts.fixedMonthObj;
      if (opts.monthMode === 'manual') {
        const enteredMn = Math.max(1, Math.min(12, Number(r.month) || opts.fixedMonthObj.mn));
        mObj = months.find(m => m.mn === enteredMn) || { mn: enteredMn, yr: activePeriodStart.yr, slot: 1 };
      }

      const day = round === 1 ? '10' : (round === 2 ? '24' : '28');
      const dateStr = `${day}/${pad2(mObj.mn)}/${mObj.yr}`;

      // Upsert matching (plot, palmNo, month, year, round)
      const existingIdx = bucket.records.findIndex(x => {
        const pd = parseRecordDate(x);
        return Number(x.plot) === plot &&
               String(x.palmNo) === palmNo &&
               pd.mn === mObj.mn &&
               pd.yr === mObj.yr &&
               Number(x.round) === round;
      });

      const recObj = {
        plot,
        subPlot: '',
        palmNo,
        month: mObj.mn,
        year: mObj.yr,
        slot: mObj.slot,
        round,
        date: dateStr,
        bunchWt: isNaN(wt) ? 0 : +wt.toFixed(2),
        nob: isNaN(nob) ? 0 : +nob.toFixed(2),
        looseFruit: 0,
        harvesterId: 'H01',
        remarks: ''
      };

      if (existingIdx >= 0) {
        bucket.records[existingIdx] = recObj;
      } else {
        bucket.records.push(recObj);
      }
      savedCount++;
    });

    if (savedCount === 0) {
      showToast('No harvest values entered yet — enter Bunch Wt or Bunch No first.');
      return false;
    }

    persistTrialYieldStore(t);
    resetRapidEntryBuffer();
    editMatrixDraft = null;
    renderAll();
    if (closeAfter) {
      closeModal(modals.rapidEntry);
    } else {
      // Advance round 1 -> 2 for continuous entry
      const rndSel = document.getElementById('yr-fixed-round');
      if (rndSel) rndSel.value = String(Math.min(3, (Number(rndSel.value) || 1) + 1));
      renderRapidEntryGrid();
      setTimeout(() => {
        const firstInp = document.querySelector('#tbody-rapid-entry input.yr-grid-input:not([readonly])');
        if (firstInp) firstInp.focus();
      }, 40);
    }
    showToast(`Saved ${savedCount} yield entry record(s) to ${t.code} (${getPeriodDisplay()})`);
    return true;
  }

  // =========================================================================
  // TAB 2: EDITING RECORDED YIELD (Screenshot 2 — 12 Months × 3 Rounds)
  // =========================================================================

  function buildEditMatrixDraftForMonth(slot) {
    const t = getCurrentTrial();
    if (!t) return [];
    const agg = buildAggregatedPalmData(t);
    const months = agg.months;
    const mObj = months[slot - 1] || months[0];

    return agg.palms.map(p => {
      const c1 = p.cells[`${mObj.slot}R1`] || { wt: '', nob: '' };
      const c2 = p.cells[`${mObj.slot}R2`] || { wt: '', nob: '' };
      const c3 = p.cells[`${mObj.slot}R3`] || { wt: '', nob: '' };
      return {
        origPlot: p.plot,
        origPalmNo: p.palmNo,
        plot: p.plot,
        palmNo: p.palmNo,
        missing: p.missing,
        r1Wt: c1.wt > 0 ? c1.wt : '',
        r1No: c1.nob > 0 ? c1.nob : '',
        r2Wt: c2.wt > 0 ? c2.wt : '',
        r2No: c2.nob > 0 ? c2.nob : '',
        r3Wt: c3.wt > 0 ? c3.wt : '',
        r3No: c3.nob > 0 ? c3.nob : ''
      };
    });
  }

  function renderEditMatrixView() {
    const t = getCurrentTrial();
    if (!t) return;
    const agg = buildAggregatedPalmData(t);
    const months = agg.months;
    const activeMonthObj = months[activeEditMonthSlot - 1] || months[0];

    // 1. Render 12 clickable Month buttons (2x6 grid)
    const monthGrid = document.getElementById('yr-edit-month-grid');
    if (monthGrid) {
      monthGrid.innerHTML = months.map(m => {
        const mTot = agg.monthlyTotals[m.slot - 1];
        const hasData = mTot && (mTot.wt > 0 || mTot.nob > 0);
        const isAct = m.slot === activeEditMonthSlot;
        return `<button type="button" class="yr-month-btn ${isAct ? 'active' : ''} ${hasData ? 'has-data' : ''}" data-slot="${m.slot}" title="${m.titleMon} ${m.yr}">${m.label}</button>`;
      }).join('');

      monthGrid.querySelectorAll('.yr-month-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          activeEditMonthSlot = Number(btn.getAttribute('data-slot')) || 1;
          editMatrixDraft = buildEditMatrixDraftForMonth(activeEditMonthSlot);
          renderEditMatrixView();
        });
      });
    }

    const activeLabel = document.getElementById('edit-active-month-label');
    if (activeLabel) {
      activeLabel.textContent = `${activeMonthObj.label} (${activeMonthObj.titleMon} ${activeMonthObj.yr})`;
    }

    if (!editMatrixDraft) {
      editMatrixDraft = buildEditMatrixDraftForMonth(activeEditMonthSlot);
    }

    // 2. Render left Select Plot No jump bar
    const plotListEl = document.getElementById('yr-plot-jump-list');
    const uniquePlots = Array.from(new Set(editMatrixDraft.map(r => Number(r.plot)))).sort((a, b) => a - b);
    if (plotListEl) {
      const items = ['all', ...uniquePlots];
      plotListEl.innerHTML = items.map(p => {
        const isAct = String(activeEditPlotFilter) === String(p);
        return `<button type="button" class="yr-plot-jump-btn ${isAct ? 'active' : ''}" data-plot="${p}">${p === 'all' ? 'All' : p}</button>`;
      }).join('');

      plotListEl.querySelectorAll('.yr-plot-jump-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          activeEditPlotFilter = btn.getAttribute('data-plot');
          renderEditMatrixView();
        });
      });
    }

    // 3. Render Round 1 / Round 2 / Round 3 editable matrix
    const tbody = document.getElementById('tbody-edit-matrix');
    if (!tbody) return;
    const allowEditPlotPalm = !!document.getElementById('chk-enable-edit-plot-palm')?.checked;

    const visibleEntries = editMatrixDraft
      .map((row, origIdx) => ({ row, origIdx }))
      .filter(({ row }) => activeEditPlotFilter === 'all' || String(row.plot) === String(activeEditPlotFilter));

    if (visibleEntries.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="10" style="text-align: center; padding: 24px; color: var(--text-muted);">
            No palms recorded for this selection yet. Click <strong>+ Add Palm Row</strong> or use the <strong>Data Entry On Yield Recording</strong> tab.
          </td>
        </tr>
      `;
      updateEditMatrixTotals(visibleEntries);
      return;
    }

    tbody.innerHTML = visibleEntries.map(({ row, origIdx }, dispIdx) => `
      <tr data-draft-idx="${origIdx}" class="${row.missing ? 'yr-row-missing' : ''}">
        <td style="text-align: center; font-family: var(--font-mono); color: var(--text-muted);">${dispIdx + 1}</td>
        <td><input type="number" class="yr-grid-input center" data-field="plot" value="${row.plot}" ${allowEditPlotPalm ? '' : 'readonly'}></td>
        <td><input type="text" class="yr-grid-input center" data-field="palmNo" value="${row.palmNo}" ${allowEditPlotPalm ? '' : 'readonly'}></td>
        <td style="text-align: center;">
          <button type="button" class="yr-mp-btn ${row.missing ? 'is-missing' : ''}" data-mp-idx="${origIdx}" title="Toggle Missing Palm (PALM_MISS)">${row.missing ? '1' : '—'}</button>
        </td>
        <td class="yr-round-start-cell"><input type="number" step="0.1" min="0" class="yr-grid-input" data-field="r1Wt" value="${row.r1Wt}" placeholder="·"></td>
        <td><input type="number" step="1" min="0" class="yr-grid-input" data-field="r1No" value="${row.r1No}" placeholder="·"></td>
        <td class="yr-round-start-cell"><input type="number" step="0.1" min="0" class="yr-grid-input" data-field="r2Wt" value="${row.r2Wt}" placeholder="·"></td>
        <td><input type="number" step="1" min="0" class="yr-grid-input" data-field="r2No" value="${row.r2No}" placeholder="·"></td>
        <td class="yr-round-start-cell"><input type="number" step="0.1" min="0" class="yr-grid-input" data-field="r3Wt" value="${row.r3Wt}" placeholder="·"></td>
        <td><input type="number" step="1" min="0" class="yr-grid-input" data-field="r3No" value="${row.r3No}" placeholder="·"></td>
      </tr>
    `).join('');

    tbody.querySelectorAll('input.yr-grid-input').forEach(inp => {
      inp.addEventListener('input', () => {
        const idx = Number(inp.closest('tr').getAttribute('data-draft-idx'));
        const field = inp.getAttribute('data-field');
        if (!editMatrixDraft[idx]) return;
        editMatrixDraft[idx][field] = inp.value;
        updateEditMatrixTotals(visibleEntries);
      });
    });

    tbody.querySelectorAll('.yr-mp-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-mp-idx'));
        if (!editMatrixDraft[idx]) return;
        editMatrixDraft[idx].missing = !editMatrixDraft[idx].missing;
        btn.classList.toggle('is-missing', editMatrixDraft[idx].missing);
        btn.textContent = editMatrixDraft[idx].missing ? '1' : '—';
        btn.closest('tr').classList.toggle('yr-row-missing', editMatrixDraft[idx].missing);
      });
    });

    attachSpreadsheetKeyboardNav(tbody, () => {
      handleAddEditMatrixPalmRow(true);
    });

    updateEditMatrixTotals(visibleEntries);
  }

  function updateEditMatrixTotals(visibleEntries) {
    let wt = 0, nob = 0;
    visibleEntries.forEach(({ row }) => {
      wt += (parseFloat(row.r1Wt) || 0) + (parseFloat(row.r2Wt) || 0) + (parseFloat(row.r3Wt) || 0);
      nob += (parseFloat(row.r1No) || 0) + (parseFloat(row.r2No) || 0) + (parseFloat(row.r3No) || 0);
    });
    const elPalms = document.getElementById('edit-live-palms');
    const elWt = document.getElementById('edit-live-wt');
    const elNob = document.getElementById('edit-live-nob');
    if (elPalms) elPalms.textContent = visibleEntries.length;
    if (elWt) elWt.textContent = `${wt.toFixed(1)} kg`;
    if (elNob) elNob.textContent = nob;
  }

  function handleAddEditMatrixPalmRow(focusNew = true) {
    if (!editMatrixDraft) editMatrixDraft = [];
    const targetPlot = activeEditPlotFilter !== 'all'
      ? Number(activeEditPlotFilter)
      : (editMatrixDraft.length ? Number(editMatrixDraft[editMatrixDraft.length - 1].plot) : 1);
    const samePlot = editMatrixDraft.filter(r => Number(r.plot) === targetPlot);
    const maxPalm = samePlot.reduce((mx, r) => Math.max(mx, parseInt(r.palmNo, 10) || 0), 0);

    editMatrixDraft.push({
      origPlot: targetPlot,
      origPalmNo: String(maxPalm + 1),
      plot: targetPlot,
      palmNo: String(maxPalm + 1),
      missing: false,
      r1Wt: '', r1No: '', r2Wt: '', r2No: '', r3Wt: '', r3No: ''
    });

    renderEditMatrixView();
    if (focusNew) {
      const tbody = document.getElementById('tbody-edit-matrix');
      const rows = tbody?.querySelectorAll('tr');
      const last = rows && rows[rows.length - 1];
      const firstInp = last?.querySelector('input.yr-grid-input:not([readonly])');
      if (firstInp) {
        firstInp.focus();
        last.scrollIntoView({ block: 'nearest' });
      }
    }
  }

  function saveEditMatrixMonth(closeAfter = false) {
    const t = getCurrentTrial();
    if (!t || !editMatrixDraft) return;
    const months = getPeriodMonths(activePeriodStart);
    const mObj = months[activeEditMonthSlot - 1] || months[0];
    const bucket = getActivePeriodBucket(t);

    // Remove existing records for THIS month (mObj.mn / mObj.yr) and replace with draft values
    bucket.records = bucket.records.filter(r => {
      const pd = parseRecordDate(r);
      return !(pd.mn === mObj.mn && pd.yr === mObj.yr);
    });

    // Update missing palm status & write non-empty round values
    editMatrixDraft.forEach(row => {
      const plot = Number(row.plot) || 1;
      const palmNo = String(row.palmNo || '1').trim();

      const currentlyMissing = isPalmMissing(t, plot, palmNo);
      if (row.missing !== currentlyMissing) {
        togglePalmMissing(t, plot, palmNo);
      }

      const roundsData = [
        { round: 1, wt: parseFloat(row.r1Wt), nob: parseFloat(row.r1No), day: '10' },
        { round: 2, wt: parseFloat(row.r2Wt), nob: parseFloat(row.r2No), day: '24' },
        { round: 3, wt: parseFloat(row.r3Wt), nob: parseFloat(row.r3No), day: '28' }
      ];

      roundsData.forEach(rd => {
        if ((!isNaN(rd.wt) && rd.wt > 0) || (!isNaN(rd.nob) && rd.nob > 0)) {
          bucket.records.push({
            plot,
            subPlot: '',
            palmNo,
            month: mObj.mn,
            year: mObj.yr,
            slot: mObj.slot,
            round: rd.round,
            date: `${rd.day}/${pad2(mObj.mn)}/${mObj.yr}`,
            bunchWt: isNaN(rd.wt) ? 0 : +rd.wt.toFixed(2),
            nob: isNaN(rd.nob) ? 0 : +rd.nob.toFixed(2),
            looseFruit: 0,
            harvesterId: 'H01',
            remarks: ''
          });
        }
      });
    });

    persistTrialYieldStore(t);
    editMatrixDraft = buildEditMatrixDraftForMonth(activeEditMonthSlot);
    renderAll();
    if (closeAfter) {
      closeModal(modals.editMatrix);
    }
    showToast(`Saved Month ${mObj.label} (${mObj.titleMon} ${mObj.yr}) for Trial ${t.code}`);
  }

  // =========================================================================
  // SECTION 3 (UNDER DATA ENTRY): OUTPUT SUMMARY, 12-MONTH MATRIX & ANALYTICS
  // =========================================================================

  function renderOutputAndAnalytics() {
    const t = getCurrentTrial();
    if (!t) return;
    const agg = buildAggregatedPalmData(t);

    // Update reference header metadata
    const elTrial = document.getElementById('out-hdr-trial');
    const elEstate = document.getElementById('out-hdr-estate');
    const elPlanting = document.getElementById('out-hdr-planting');
    const elPeriod = document.getElementById('out-hdr-period');
    const elPha = document.getElementById('out-hdr-pha');
    if (elTrial) elTrial.textContent = `${t.code}`;
    if (elEstate) elEstate.textContent = t.estate || 'MPOB Station';
    if (elPlanting) elPlanting.textContent = t.plantingYear || '2007';
    if (elPeriod) elPeriod.textContent = getPeriodMonthLabel();
    if (elPha) elPha.textContent = agg.pha;

    // Populate output plot filter
    const plotSel = document.getElementById('output-filter-plot');
    const selectedPlot = plotSel ? plotSel.value : 'all';
    if (plotSel) {
      plotSel.innerHTML = '<option value="all">All Plots</option>' +
        agg.plots.map(pl => `<option value="${pl.plot}" ${String(pl.plot) === String(selectedPlot) ? 'selected' : ''}>Plot ${pl.plot}</option>`).join('');
    }
    const filterPlot = plotSel ? plotSel.value : 'all';

    renderCalculatedSummaryTable(agg, filterPlot);
    renderTwelveMonthOutputMatrix(agg, filterPlot);
    renderAnalyticsCharts(agg);
  }

  function renderCalculatedSummaryTable(agg, filterPlot) {
    const tbody = document.getElementById('tbody-output-summary');
    const tfoot = document.getElementById('tfoot-output-summary');
    if (!tbody || !tfoot) return;

    const level = document.getElementById('output-summary-level')?.value || 'palm';

    if (level === 'plot') {
      const plots = agg.plots.filter(pl => filterPlot === 'all' || String(pl.plot) === String(filterPlot));
      if (plots.length === 0) {
        tbody.innerHTML = '<tr><td colspan="9" style="text-align:center; padding: 24px; color: var(--text-muted);">No yield records yet for this period.</td></tr>';
        tfoot.innerHTML = '';
        return;
      }

      tbody.innerHTML = plots.map(pl => `
        <tr>
          <td style="font-weight: 700;">Plot ${pl.plot}</td>
          <td style="font-family: var(--font-mono);">N = ${pl.activePalms} palms</td>
          <td style="text-align: center; font-family: var(--font-mono); color: ${pl.missingPalms ? '#b91c1c' : 'var(--text-faint)'};">${pl.missingPalms || ''}</td>
          <td class="num">${pl.bwtTot.toFixed(1)}</td>
          <td class="num">${pl.bnoTot.toFixed(0)}</td>
          <td class="num">${pl.abwt.toFixed(2)}</td>
          <td class="num">${pl.abno.toFixed(1)}</td>
          <td class="num">${pl.bwtKgP.toFixed(2)}</td>
          <td class="num" style="background: #f0fdf4; color: var(--brand-green); font-weight: 700;">${pl.ffb.toFixed(2)}</td>
        </tr>
      `).join('');
    } else {
      const palms = agg.palms.filter(p => filterPlot === 'all' || String(p.plot) === String(filterPlot));
      if (palms.length === 0) {
        tbody.innerHTML = '<tr><td colspan="9" style="text-align:center; padding: 24px; color: var(--text-muted);">No yield records yet for this period.</td></tr>';
        tfoot.innerHTML = '';
        return;
      }

      let lastPlot = null;
      tbody.innerHTML = palms.map(p => {
        const sepStyle = (lastPlot !== null && lastPlot !== p.plot) ? 'border-top: 2px solid #cbd5e1;' : '';
        lastPlot = p.plot;
        return `
          <tr class="${p.missing ? 'yr-row-missing' : ''}" style="${sepStyle}">
            <td style="font-weight: 600; font-family: var(--font-mono);">${p.plot}</td>
            <td style="font-family: var(--font-mono);">${p.palmNo}</td>
            <td style="text-align: center; font-family: var(--font-mono); font-weight: 700; color: #b91c1c;">${p.missing ? '1' : ''}</td>
            <td class="num">${p.missing ? '—' : p.bwtTot.toFixed(1)}</td>
            <td class="num">${p.missing ? '—' : p.bnoTot.toFixed(0)}</td>
            <td class="num">${p.missing ? '—' : p.abwt.toFixed(2)}</td>
            <td class="num">${p.missing ? '—' : p.abno.toFixed(1)}</td>
            <td class="num">${p.missing ? '—' : p.bwtKgP.toFixed(2)}</td>
            <td class="num" style="background: #f0fdf4; color: var(--brand-green); font-weight: 700;">${p.missing ? '—' : p.ffb.toFixed(2)}</td>
          </tr>
        `;
      }).join('');
    }

    const tot = agg.totals;
    tfoot.innerHTML = `
      <tr style="background-color: var(--bg-subtle); font-weight: 700; border-top: 2px solid var(--border-strong);">
        <td colspan="2">TRIAL MEAN (N = ${tot.activePalms} active palms)</td>
        <td style="text-align: center; color: #b91c1c;">${tot.missingPalms || ''}</td>
        <td class="num">${tot.bwtTot.toFixed(1)}</td>
        <td class="num">${tot.bnoTot.toFixed(0)}</td>
        <td class="num">${tot.abwt.toFixed(2)}</td>
        <td class="num">${tot.abno.toFixed(1)}</td>
        <td class="num">${tot.bwtKgP.toFixed(2)}</td>
        <td class="num" style="background: #dcfce7; color: var(--brand-green);">${tot.ffb.toFixed(2)}</td>
      </tr>
    `;
  }

  function renderTwelveMonthOutputMatrix(agg, filterPlot) {
    const thead = document.getElementById('thead-output-matrix');
    const tbody = document.getElementById('tbody-output-matrix');
    if (!thead || !tbody) return;

    const metric = document.getElementById('matrix-metric-mode')?.value || 'bwt';
    const includeR3 = !!document.getElementById('chk-matrix-include-r3')?.checked;
    const rounds = includeR3 ? [1, 2, 3] : [1, 2];
    const prefix = metric === 'bwt' ? 'BWT' : 'BNO';
    const totLabel = metric === 'bwt' ? 'BWT TOT' : 'BNO TOT';

    const row1Cols = agg.months.map(m =>
      rounds.map(r => `<th style="text-align: right; background: #f8fafc;">${m.shortMon} P${r}</th>`).join('')
    ).join('');
    const row2Cols = agg.months.map(m =>
      rounds.map(r => `<th style="text-align: right; font-family: var(--font-mono); font-size: 0.7rem; color: var(--text-muted);">${prefix}${m.slot}R${r}</th>`).join('')
    ).join('');

    thead.innerHTML = `
      <tr>
        <th rowspan="2" class="sticky-col-1">PLOT_NO</th>
        <th rowspan="2">PALM_NO</th>
        <th rowspan="2" style="text-align: center;">PALM_MISS</th>
        ${row1Cols}
        <th rowspan="2" class="sticky-total" style="text-align: right;">${totLabel}</th>
      </tr>
      <tr>
        ${row2Cols}
      </tr>
    `;

    const palms = agg.palms.filter(p => filterPlot === 'all' || String(p.plot) === String(filterPlot));
    if (palms.length === 0) {
      tbody.innerHTML = `<tr><td colspan="${4 + agg.months.length * rounds.length}" style="text-align: center; padding: 24px; color: var(--text-muted);">No records in this recording period.</td></tr>`;
      return;
    }

    let lastPlot = null;
    tbody.innerHTML = palms.map(p => {
      const sepStyle = (lastPlot !== null && lastPlot !== p.plot) ? 'border-top: 2px solid #cbd5e1;' : '';
      lastPlot = p.plot;
      const cellsHtml = agg.months.map(m =>
        rounds.map(r => {
          const c = p.cells[`${m.slot}R${r}`];
          const val = c ? (metric === 'bwt' ? c.wt : c.nob) : 0;
          return `<td class="num">${val > 0 ? (metric === 'bwt' ? val.toFixed(1) : val.toFixed(0)) : ''}</td>`;
        }).join('')
      ).join('');

      const totVal = metric === 'bwt' ? p.bwtTot.toFixed(1) : p.bnoTot.toFixed(0);
      return `
        <tr class="${p.missing ? 'yr-row-missing' : ''}" style="${sepStyle}">
          <td class="sticky-col-1" style="font-weight: 700; font-family: var(--font-mono);">${p.plot}</td>
          <td style="font-family: var(--font-mono);">${p.palmNo}</td>
          <td style="text-align: center; color: #b91c1c; font-weight: 700;">${p.missing ? '1' : ''}</td>
          ${cellsHtml}
          <td class="num sticky-total">${totVal}</td>
        </tr>
      `;
    }).join('');
  }

  function renderAnalyticsCharts(agg) {
    // Chart 1: Mean FFB Yield (t/ha) by Plot
    const svgPlot = document.getElementById('svg-plot-ffb-chart');
    if (svgPlot) {
      const plots = agg.plots;
      if (plots.length === 0) {
        svgPlot.innerHTML = '<text x="230" y="120" text-anchor="middle" fill="#94a3b8" font-size="13">No plot yield data available</text>';
      } else {
        const W = 460, H = 240, padL = 44, padR = 16, padT = 22, padB = 34;
        const chartW = W - padL - padR;
        const chartH = H - padT - padB;
        const maxVal = Math.max(25, ...plots.map(p => p.ffb)) * 1.15;
        const barSlot = chartW / plots.length;
        const barW = Math.min(54, barSlot * 0.56);

        let html = '';
        for (let i = 0; i <= 4; i++) {
          const v = (maxVal / 4) * i;
          const y = padT + chartH - (v / maxVal) * chartH;
          html += `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="#e2e8f0" stroke-dasharray="3,3"/>`;
          html += `<text x="${padL - 6}" y="${y + 4}" text-anchor="end" font-size="10" fill="#64748b">${v.toFixed(0)}</text>`;
        }

        plots.forEach((pl, i) => {
          const x = padL + i * barSlot + (barSlot - barW) / 2;
          const h = (pl.ffb / maxVal) * chartH;
          const y = padT + chartH - h;
          html += `
            <rect x="${x}" y="${y}" width="${barW}" height="${Math.max(2, h)}" rx="4" fill="#166534">
              <title>Plot ${pl.plot}: ${pl.ffb.toFixed(2)} t/ha (ABWT ${pl.abwt.toFixed(2)} kg)</title>
            </rect>
            <text x="${x + barW / 2}" y="${y - 5}" text-anchor="middle" font-size="10" font-weight="700" fill="#166534">${pl.ffb.toFixed(1)}</text>
            <text x="${x + barW / 2}" y="${H - 12}" text-anchor="middle" font-size="10.5" font-weight="600" fill="#334155">Plot ${pl.plot}</text>
          `;
        });
        svgPlot.innerHTML = html;
      }
    }

    // Chart 2: Monthly Total Bunch Weight (kg)
    const svgMon = document.getElementById('svg-monthly-ffb-chart');
    if (svgMon) {
      const mData = agg.monthlyTotals;
      const W = 460, H = 240, padL = 46, padR = 14, padT = 22, padB = 34;
      const chartW = W - padL - padR;
      const chartH = H - padT - padB;
      const maxWt = Math.max(50, ...mData.map(m => m.wt)) * 1.15;
      const slotW = chartW / 12;
      const barW = Math.max(12, slotW * 0.62);

      let html = '';
      for (let i = 0; i <= 4; i++) {
        const v = (maxWt / 4) * i;
        const y = padT + chartH - (v / maxWt) * chartH;
        html += `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="#e2e8f0" stroke-dasharray="3,3"/>`;
        html += `<text x="${padL - 6}" y="${y + 4}" text-anchor="end" font-size="10" fill="#64748b">${v.toFixed(0)}</text>`;
      }

      mData.forEach((m, i) => {
        const x = padL + i * slotW + (slotW - barW) / 2;
        const h = (m.wt / maxWt) * chartH;
        const y = padT + chartH - h;
        html += `
          <rect x="${x}" y="${y}" width="${barW}" height="${Math.max(1, h)}" rx="3" fill="#d97706">
            <title>${m.titleMon} ${m.yr}: ${m.wt.toFixed(1)} kg (${m.nob} bunches)</title>
          </rect>
          ${m.wt > 0 ? `<text x="${x + barW / 2}" y="${y - 4}" text-anchor="middle" font-size="8.5" font-weight="600" fill="#92400e">${Math.round(m.wt)}</text>` : ''}
          <text x="${x + barW / 2}" y="${H - 12}" text-anchor="middle" font-size="9.5" font-weight="600" fill="#475569">${m.shortMon}</text>
        `;
      });
      svgMon.innerHTML = html;
    }
  }

  // =========================================================================
  // EXCEL (.xlsx) & CSV (.csv) EXPORTS (MATCHING BOTH REFERENCE SHEETS)
  // =========================================================================

  function buildOutputMatrixAoA(trial, start, end) {
    const agg = buildAggregatedPalmData(trial, start, end);
    const includeR3 = !!document.getElementById('chk-matrix-include-r3')?.checked;
    const rounds = includeR3 ? [1, 2, 3] : [1, 2];

    const headerMeta = [
      ['AGRONOMI & TEKNOLOGI GEOSPATIAL MPOB'],
      [`Trial : ${trial.code} (${trial.estate || 'MPOB Station'})`],
      [`Location : ${trial.estate || 'MPOB Station'}`],
      [`Year of Planting : ${trial.plantingYear || '2007'}`],
      [`Type of Data : FFB Yield (${getPeriodMonthLabel(start, end)})`],
      []
    ];

    const row1 = ['', '', ''];
    const row2 = ['PLOT_NO', 'PALM_NO', 'PALM_MISS'];
    agg.months.forEach(m => {
      rounds.forEach(r => {
        row1.push(`${m.shortMon} P${r}`);
        row2.push(`BWT${m.slot}R${r}`);
      });
    });
    row1.push('');
    row2.push('BWT TOT');

    const dataRows = [];
    let lastPlot = null;
    agg.palms.forEach(p => {
      if (lastPlot !== null && lastPlot !== p.plot) {
        dataRows.push([]); // clean visual plot separator matching yield-recording-output.HEIC
      }
      lastPlot = p.plot;
      const line = [p.plot, Number(p.palmNo) || p.palmNo, p.missing ? 1 : ''];
      agg.months.forEach(m => {
        rounds.forEach(r => {
          const c = p.cells[`${m.slot}R${r}`];
          line.push(c && c.wt > 0 ? +c.wt.toFixed(1) : '');
        });
      });
      line.push(+p.bwtTot.toFixed(1));
      dataRows.push(line);
    });

    return { aoa: [...headerMeta, row1, row2, ...dataRows], csvHeaders: row2, csvRows: dataRows.filter(r => r.length > 0) };
  }

  function buildCalculatedSummaryAoA(trial, start, end) {
    const agg = buildAggregatedPalmData(trial, start, end);

    const headerMeta = [
      ['AGRONOMI & TEKNOLOGI GEOSPATIAL MPOB', '', '', '', '', 'Formula:', 'ABWT = (BWT TOTAL / BNO TOTAL)'],
      [`Trial : ${trial.code}`, '', '', '', '', '', 'ABNO = (BNO TOTAL / N (Jumlah pkk))'],
      [`Location : ${trial.estate || 'MPOB Station'}`, '', '', '', '', '', 'BWT (kg/P) = (BWT TOTAL / N (Jumlah pkk))'],
      [`Year of Planting : ${trial.plantingYear || '2007'}`, '', '', '', '', '', `FFB = (BWT kg/P x Pha (${agg.pha}) / 1000)`],
      [`Type of Data : FFB Yield (${getPeriodMonthLabel(start, end)})`],
      []
    ];

    const cols = ['PLOT_NO', 'PALM_NO', 'PALM_MISS', 'BWT TOT', 'BNO TOT', 'ABWT', 'ABNO', 'BWT (kg/P)', 'FFB'];
    const dataRows = [];
    let lastPlot = null;

    agg.palms.forEach(p => {
      if (lastPlot !== null && lastPlot !== p.plot) {
        dataRows.push([]);
      }
      lastPlot = p.plot;
      dataRows.push([
        p.plot,
        Number(p.palmNo) || p.palmNo,
        p.missing ? 1 : '',
        p.missing ? '' : +p.bwtTot.toFixed(1),
        p.missing ? '' : +p.bnoTot.toFixed(0),
        p.missing ? '' : +p.abwt.toFixed(2),
        p.missing ? '' : +p.abno.toFixed(1),
        p.missing ? '' : +p.bwtKgP.toFixed(2),
        p.missing ? '' : +p.ffb.toFixed(2)
      ]);
    });

    return { aoa: [...headerMeta, cols, ...dataRows], csvHeaders: cols, csvRows: dataRows.filter(r => r.length > 0) };
  }

  function exportYieldFile(format, layout, trialCode = currentCode, start = activePeriodStart, end = activePeriodEnd) {
    const trial = getTrialByCode(trialCode);
    if (!trial) return;
    const tag = `${trial.code}_${pad2(start.mn)}${start.yr}-${pad2(end.mn)}${end.yr}`;

    if (format === 'xlsx') {
      if (typeof window.XLSX === 'undefined') {
        showToast('Excel library not loaded — exporting CSV instead.');
        exportYieldFile('csv', layout === 'both' ? 'summary' : layout, trialCode, start, end);
        return;
      }
      const wb = window.XLSX.utils.book_new();
      if (layout === 'both' || layout === 'matrix') {
        const mData = buildOutputMatrixAoA(trial, start, end);
        const ws1 = window.XLSX.utils.aoa_to_sheet(mData.aoa);
        window.XLSX.utils.book_append_sheet(wb, ws1, 'Yield_Output_Matrix');
      }
      if (layout === 'both' || layout === 'summary') {
        const sData = buildCalculatedSummaryAoA(trial, start, end);
        const ws2 = window.XLSX.utils.aoa_to_sheet(sData.aoa);
        window.XLSX.utils.book_append_sheet(wb, ws2, 'FFB_Yield_Summary');
      }
      const suffix = layout === 'matrix' ? 'OutputMatrix' : (layout === 'summary' ? 'FFBSummary' : 'YieldRecording');
      window.XLSX.writeFile(wb, `${tag}_${suffix}.xlsx`);
      showToast(`Exported Excel file: ${tag}_${suffix}.xlsx`);
    } else {
      const effectiveLayout = layout === 'matrix' ? 'matrix' : 'summary';
      const data = effectiveLayout === 'matrix'
        ? buildOutputMatrixAoA(trial, start, end)
        : buildCalculatedSummaryAoA(trial, start, end);

      const lines = [data.csvHeaders.join(',')];
      data.csvRows.forEach(r => {
        lines.push(r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','));
      });

      const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const suffix = effectiveLayout === 'matrix' ? 'OutputMatrix' : 'FFBSummary';
      a.href = url;
      a.download = `${tag}_${suffix}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast(`Exported CSV file: ${tag}_${suffix}.csv`);
    }
  }

  // =========================================================================
  // MODALS: SELECTION (Screenshots 3 & 5), EXPORT (Screenshot 4), CALC, MISSING, PRINT, BACKUP, DELETE
  // =========================================================================

  function getSelectablePeriodsForTrial(trial) {
    ensureTrialYieldStore(trial);
    const list = Object.values(trial.yieldPeriods).map(b => ({ start: b.start, end: b.end }));
    // Always include active period if not present
    const actKey = getPeriodKey(activePeriodStart, activePeriodEnd);
    if (!trial.yieldPeriods[actKey]) {
      list.unshift({ start: { ...activePeriodStart }, end: { ...activePeriodEnd } });
    }
    return list.sort((a, b) => (b.start.yr * 12 + b.start.mn) - (a.start.yr * 12 + a.start.mn));
  }

  function openSelectionDialog(mode = 'entry') {
    selectionMode = mode;
    modalSelectedCode = currentCode;

    const title = document.getElementById('yield-selection-title');
    const step2Pill = document.getElementById('step1-next-pill-label');
    const btnLbl = document.getElementById('btn-confirm-yield-selection-label');
    if (title) {
      if (mode === 'entry') title.textContent = 'New Round Harvesting Data Entry — Step 1: Choose Trial & Period';
      else if (mode === 'edit') title.textContent = 'Edit Recorded Yield Data — Step 1: Choose Trial & Period';
      else title.textContent = 'Change Active Trial & Recording Period';
    }
    if (step2Pill) {
      step2Pill.textContent = mode === 'entry' ? 'Enter Yield Data' : (mode === 'edit' ? 'Edit Monthly Rounds' : 'View Output');
    }
    if (btnLbl) {
      btnLbl.textContent = mode === 'entry'
        ? 'Next: Start Data Entry →'
        : (mode === 'edit' ? 'Next: Open Yield Editor →' : 'Apply Trial & Period');
    }

    const renderTrialAndYears = () => {
      const selTrial = getTrialByCode(modalSelectedCode);
      const pill = document.getElementById('sel-chosen-trial-pill');
      if (pill && selTrial) {
        pill.textContent = `Selected: ${selTrial.code} (${selTrial.estate || 'MPOB'})`;
      }
      const phaInp = document.getElementById('sel-density-pha');
      if (phaInp && selTrial) {
        phaInp.value = getTrialDensity(selTrial);
      }

      const tBody = document.getElementById('selection-trials-tbody');
      if (tBody) {
        tBody.innerHTML = trials.map(tr => {
          const isSel = tr.code === modalSelectedCode;
          return `
            <tr data-code="${tr.code}" style="cursor: pointer; ${isSel ? 'background-color: var(--brand-green-bg); font-weight: 700;' : ''}">
              <td style="${isSel ? 'color: var(--brand-green);' : ''} font-family: var(--font-mono);">${tr.code}</td>
              <td>${tr.estate || 'MPOB Station'}</td>
            </tr>
          `;
        }).join('');

        tBody.querySelectorAll('tr').forEach(tr => {
          tr.addEventListener('click', () => {
            modalSelectedCode = tr.getAttribute('data-code');
            renderTrialAndYears();
          });
        });
      }

      const periods = getSelectablePeriodsForTrial(selTrial);
      const yBody = document.getElementById('selection-years-tbody');
      if (yBody) {
        const curKey = getPeriodKey(activePeriodStart, activePeriodEnd);
        yBody.innerHTML = periods.map(p => {
          const pKey = getPeriodKey(p.start, p.end);
          const isSel = pKey === curKey;
          return `
            <tr data-sm="${p.start.mn}" data-sy="${p.start.yr}" data-em="${p.end.mn}" data-ey="${p.end.yr}"
                style="cursor: pointer; ${isSel ? 'background-color: var(--brand-green-bg); font-weight: 700; color: var(--brand-green);' : ''}">
              <td style="font-family: var(--font-mono);">${pad2(p.start.mn)}/${p.start.yr} — ${pad2(p.end.mn)}/${p.end.yr}</td>
            </tr>
          `;
        }).join('');

        yBody.querySelectorAll('tr').forEach(tr => {
          tr.addEventListener('click', () => {
            document.getElementById('sel-period-start-mn').value = tr.getAttribute('data-sm');
            document.getElementById('sel-period-start-yr').value = tr.getAttribute('data-sy');
            document.getElementById('sel-period-end-mn').value = tr.getAttribute('data-em');
            document.getElementById('sel-period-end-yr').value = tr.getAttribute('data-ey');
            yBody.querySelectorAll('tr').forEach(r => { r.style.backgroundColor = ''; r.style.fontWeight = ''; r.style.color = ''; });
            tr.style.backgroundColor = 'var(--brand-green-bg)';
            tr.style.fontWeight = '700';
            tr.style.color = 'var(--brand-green)';
          });
        });
      }
    };

    document.getElementById('sel-period-start-mn').value = activePeriodStart.mn;
    document.getElementById('sel-period-start-yr').value = activePeriodStart.yr;
    document.getElementById('sel-period-end-mn').value = activePeriodEnd.mn;
    document.getElementById('sel-period-end-yr').value = activePeriodEnd.yr;

    renderTrialAndYears();
    openModal(modals.selection);
  }

  function openRapidEntryPopout() {
    const t = getCurrentTrial();
    activeWorkspaceMode = 'entry';
    populateFixedMonthDropdown();
    resetRapidEntryBuffer();

    const summary = `${t?.code || currentCode} · ${getPeriodDisplay()}`;
    const badge = document.getElementById('entry-modal-trial-badge');
    const step1Lbl = document.getElementById('entry-step1-summary');
    if (badge) badge.textContent = summary;
    if (step1Lbl) step1Lbl.textContent = `1. ${summary}`;

    renderRapidEntryGrid();
    openModal(modals.rapidEntry);

    setTimeout(() => {
      const firstInput = document.querySelector('#tbody-rapid-entry input.yr-grid-input:not([readonly])');
      if (firstInput) firstInput.focus();
    }, 80);
  }

  function openEditMatrixPopout() {
    const t = getCurrentTrial();
    activeWorkspaceMode = 'edit';
    activeEditPlotFilter = 'all';
    editMatrixDraft = buildEditMatrixDraftForMonth(activeEditMonthSlot);

    const summary = `${t?.code || currentCode} · ${getPeriodDisplay()}`;
    const badge = document.getElementById('edit-modal-trial-badge');
    const step1Lbl = document.getElementById('edit-step1-summary');
    if (badge) badge.textContent = summary;
    if (step1Lbl) step1Lbl.textContent = `1. ${summary}`;

    renderEditMatrixView();
    openModal(modals.editMatrix);

    setTimeout(() => {
      const firstInput = document.querySelector('#tbody-edit-matrix input.yr-grid-input:not([readonly])');
      if (firstInput) firstInput.focus();
    }, 80);
  }

  function openExportDialog() {
    exportSelectedCode = currentCode;
    exportSelectedPeriod = { start: { ...activePeriodStart }, end: { ...activePeriodEnd } };

    const renderExportSelectors = () => {
      const tBody = document.getElementById('export-trials-tbody');
      if (tBody) {
        tBody.innerHTML = trials.map(tr => {
          const isSel = tr.code === exportSelectedCode;
          return `
            <tr data-code="${tr.code}" style="cursor: pointer; ${isSel ? 'background-color: var(--brand-green-bg); font-weight: 700;' : ''}">
              <td style="${isSel ? 'color: var(--brand-green);' : ''} font-family: var(--font-mono);">${tr.code}</td>
              <td>${tr.estate || 'MPOB Station'}</td>
            </tr>
          `;
        }).join('');
        tBody.querySelectorAll('tr').forEach(tr => {
          tr.addEventListener('click', () => {
            exportSelectedCode = tr.getAttribute('data-code');
            const periods = getSelectablePeriodsForTrial(getTrialByCode(exportSelectedCode));
            if (periods.length) exportSelectedPeriod = periods[0];
            renderExportSelectors();
          });
        });
      }

      const selTrial = getTrialByCode(exportSelectedCode);
      const periods = getSelectablePeriodsForTrial(selTrial);
      const yBody = document.getElementById('export-years-tbody');
      if (yBody) {
        const curKey = getPeriodKey(exportSelectedPeriod.start, exportSelectedPeriod.end);
        yBody.innerHTML = periods.map(p => {
          const isSel = getPeriodKey(p.start, p.end) === curKey;
          return `
            <tr data-sm="${p.start.mn}" data-sy="${p.start.yr}" data-em="${p.end.mn}" data-ey="${p.end.yr}"
                style="cursor: pointer; ${isSel ? 'background-color: var(--brand-green-bg); font-weight: 700; color: var(--brand-green);' : ''}">
              <td style="font-family: var(--font-mono);">${pad2(p.start.mn)}/${p.start.yr} — ${pad2(p.end.mn)}/${p.end.yr}</td>
            </tr>
          `;
        }).join('');
        yBody.querySelectorAll('tr').forEach(tr => {
          tr.addEventListener('click', () => {
            exportSelectedPeriod = {
              start: { mn: Number(tr.getAttribute('data-sm')), yr: Number(tr.getAttribute('data-sy')) },
              end: { mn: Number(tr.getAttribute('data-em')), yr: Number(tr.getAttribute('data-ey')) }
            };
            renderExportSelectors();
          });
        });
      }
    };

    renderExportSelectors();
    openModal(modals.exportData);
  }

  function openCalcModal() {
    const t = getCurrentTrial();
    if (!t) return;
    const agg = buildAggregatedPalmData(t);

    document.getElementById('calc-trial-code').textContent = t.code;
    document.getElementById('calc-estate').textContent = t.estate || 'MPOB Station';
    document.getElementById('calc-period').textContent = getPeriodDisplay();
    document.getElementById('calc-density').textContent = `${agg.pha} palms/ha`;

    document.getElementById('calc-bno-tot').textContent = agg.totals.bnoTot.toFixed(0);
    document.getElementById('calc-bwt-tot').textContent = `${agg.totals.bwtTot.toFixed(1)} kg`;
    document.getElementById('calc-bwt-kgp').textContent = `BWT (kg/P): ${agg.totals.bwtKgP.toFixed(2)} kg`;
    document.getElementById('calc-abwt').textContent = `${agg.totals.abwt.toFixed(2)} kg`;
    document.getElementById('calc-ffb-tonnes').textContent = agg.totals.ffb.toFixed(2);

    openModal(modals.calc);
  }

  function openPrintModal() {
    const t = getCurrentTrial();
    if (!t) return;
    const agg = buildAggregatedPalmData(t);

    document.getElementById('report-trial-code').textContent = `${t.code}`;
    document.getElementById('report-estate').textContent = t.estate || 'MPOB Station';
    document.getElementById('report-planting-year').textContent = t.plantingYear || '2007';
    document.getElementById('report-cycle').textContent = getPeriodMonthLabel();
    document.getElementById('report-density').textContent = agg.pha;

    const tbody = document.getElementById('report-palms-tbody');
    if (tbody) {
      tbody.innerHTML = agg.palms.map(p => `
        <tr>
          <td style="padding: 4px 8px; border: 1px solid #e2e8f0;">${p.plot}</td>
          <td style="padding: 4px 8px; border: 1px solid #e2e8f0;">${p.palmNo}</td>
          <td style="padding: 4px 8px; border: 1px solid #e2e8f0; text-align: center;">${p.missing ? '1' : ''}</td>
          <td style="padding: 4px 8px; border: 1px solid #e2e8f0; text-align: right;">${p.missing ? '' : p.bwtTot.toFixed(1)}</td>
          <td style="padding: 4px 8px; border: 1px solid #e2e8f0; text-align: right;">${p.missing ? '' : p.bnoTot.toFixed(0)}</td>
          <td style="padding: 4px 8px; border: 1px solid #e2e8f0; text-align: right;">${p.missing ? '' : p.abwt.toFixed(2)}</td>
          <td style="padding: 4px 8px; border: 1px solid #e2e8f0; text-align: right;">${p.missing ? '' : p.abno.toFixed(1)}</td>
          <td style="padding: 4px 8px; border: 1px solid #e2e8f0; text-align: right;">${p.missing ? '' : p.bwtKgP.toFixed(2)}</td>
          <td style="padding: 4px 8px; border: 1px solid #e2e8f0; text-align: right; font-weight: 700;">${p.missing ? '' : p.ffb.toFixed(2)}</td>
        </tr>
      `).join('');
    }

    document.getElementById('report-summary-text').textContent =
      `N = ${agg.totals.activePalms} palms · BWT TOT: ${agg.totals.bwtTot.toFixed(1)} kg · ABWT: ${agg.totals.abwt.toFixed(2)} kg · Mean FFB: ${agg.totals.ffb.toFixed(2)} t/ha`;

    openModal(modals.print);
  }

  // Missing Palm Modal
  let missingDraft = [];
  function openMissingPalmsModal() {
    const t = getCurrentTrial();
    if (!t) return;
    ensureTrialYieldStore(t);
    missingDraft = (t.missingPalms || []).map(m => ({ ...m, del: false }));
    renderMissingPalmsTable();
    openModal(modals.missing);
  }

  function renderMissingPalmsTable() {
    const tbody = document.getElementById('missing-palms-tbody');
    if (!tbody) return;
    tbody.innerHTML = missingDraft.map((m, idx) => `
      <tr data-idx="${idx}" class="${m.del ? 'yr-row-deleted' : ''}">
        <td style="text-align: center;">${idx + 1}</td>
        <td style="text-align: center;"><input type="checkbox" class="mp-del-chk" ${m.del ? 'checked' : ''}></td>
        <td><input type="number" class="cell-edit-input" data-field="plot" value="${m.plot || 1}" style="width: 55px;"></td>
        <td><input type="text" class="cell-edit-input" data-field="subPlot" value="${m.subPlot || ''}" style="width: 48px;"></td>
        <td><input type="text" class="cell-edit-input" data-field="palmNo" value="${m.palmNo || ''}" style="width: 68px;"></td>
        <td><input type="text" class="cell-edit-input" data-field="censusDate" value="${m.censusDate || ''}" style="width: 95px;"></td>
        <td><input type="text" class="cell-edit-input" data-field="status" value="${m.status || 'Dead / Missing'}"></td>
        <td style="text-align: center;">
          <select class="cell-edit-input" data-field="replaced">
            <option value="No" ${m.replaced !== 'Yes' ? 'selected' : ''}>No</option>
            <option value="Yes" ${m.replaced === 'Yes' ? 'selected' : ''}>Yes</option>
          </select>
        </td>
      </tr>
    `).join('');

    tbody.querySelectorAll('input.cell-edit-input, select.cell-edit-input').forEach(inp => {
      inp.addEventListener('input', () => {
        const idx = Number(inp.closest('tr').getAttribute('data-idx'));
        missingDraft[idx][inp.getAttribute('data-field')] = inp.value;
      });
    });
    tbody.querySelectorAll('.mp-del-chk').forEach(chk => {
      chk.addEventListener('change', () => {
        const idx = Number(chk.closest('tr').getAttribute('data-idx'));
        missingDraft[idx].del = chk.checked;
        chk.closest('tr').classList.toggle('yr-row-deleted', chk.checked);
      });
    });
  }

  // Backup Excel Upload + Sample Template
  function downloadSampleExcel() {
    if (typeof window.XLSX === 'undefined') {
      showToast('Excel library not loaded.');
      return;
    }
    const t = getCurrentTrial();
    const code = t ? t.code : 'DTP1';
    const m1 = activePeriodStart.mn;
    const y1 = activePeriodStart.yr;
    const sampleRows = [
      { PLOT_NO: 1, PALM_NO: 1, MONTH: m1, YEAR: y1, ROUND_NO: 1, BUNCH_WT_KG: 22.5, BUNCH_NO: 1 },
      { PLOT_NO: 1, PALM_NO: 2, MONTH: m1, YEAR: y1, ROUND_NO: 1, BUNCH_WT_KG: 18.0, BUNCH_NO: 1 },
      { PLOT_NO: 1, PALM_NO: 3, MONTH: m1, YEAR: y1, ROUND_NO: 2, BUNCH_WT_KG: 31.0, BUNCH_NO: 2 },
      { PLOT_NO: 2, PALM_NO: 1, MONTH: m1, YEAR: y1, ROUND_NO: 1, BUNCH_WT_KG: 26.5, BUNCH_NO: 2 }
    ];
    const ws = window.XLSX.utils.json_to_sheet(sampleRows);
    const wb = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(wb, ws, 'YieldRecording');
    window.XLSX.writeFile(wb, `Sample_Yield_Recording_${code}.xlsx`);
    showToast('Downloaded Sample Yield Recording Excel (.xlsx)');
  }

  function processBackupExcelFile(file) {
    if (!file || typeof window.XLSX === 'undefined') return;
    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const data = new Uint8Array(evt.target.result);
        const wb = window.XLSX.read(data, { type: 'array' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const rowsAoA = window.XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });

        // Find header row (supports both row-based and 12-month BWT1R1 matrix sheets!)
        let headerRowIdx = rowsAoA.findIndex(r => r.some(c => /PLOT_NO|PLOT/i.test(String(c))));
        if (headerRowIdx < 0) headerRowIdx = 0;

        const headers = rowsAoA[headerRowIdx].map(h => String(h || '').trim().toUpperCase().replace(/\s+/g, '_'));
        const isMatrix = headers.some(h => /^BWT\d+R\d+$/.test(h));
        const months = getPeriodMonths(activePeriodStart);
        const parsedRecords = [];

        for (let i = headerRowIdx + 1; i < rowsAoA.length; i++) {
          const rowArr = rowsAoA[i];
          if (!rowArr || rowArr.every(v => String(v).trim() === '')) continue;
          const obj = {};
          headers.forEach((h, ci) => { obj[h] = rowArr[ci]; });
          const plot = Number(obj.PLOT_NO || obj.PLOT);
          const palmNo = String(obj.PALM_NO || obj.PALM || '').trim();
          if (!plot || !palmNo) continue;

          if (isMatrix) {
            headers.forEach(h => {
              const m = h.match(/^BWT(\d+)R(\d+)$/);
              if (m) {
                const slot = Number(m[1]);
                const round = Number(m[2]);
                const wt = parseFloat(obj[h]);
                if (!isNaN(wt) && wt > 0) {
                  const mInfo = months[slot - 1] || months[0];
                  parsedRecords.push({
                    plot, subPlot: '', palmNo, month: mInfo.mn, year: mInfo.yr, slot, round,
                    date: `${round === 1 ? '10' : '24'}/${pad2(mInfo.mn)}/${mInfo.yr}`,
                    bunchWt: +wt.toFixed(2), nob: Math.max(1, Math.round(wt / 18)), looseFruit: 0, harvesterId: 'IMP', remarks: ''
                  });
                }
              }
            });
          } else {
            const wt = parseFloat(obj.BUNCH_WT_KG || obj.BUNCH_WT || obj.BWT || 0) || 0;
            const nob = parseFloat(obj.BUNCH_NO || obj.NO_BUNCH || obj.NOB || 0) || 0;
            const mn = Math.max(1, Math.min(12, Number(obj.MONTH || activePeriodStart.mn)));
            const yr = Number(obj.YEAR || activePeriodStart.yr);
            const round = Math.max(1, Math.min(3, Number(obj.ROUND_NO || obj.ROUND || 1)));
            if (wt > 0 || nob > 0) {
              parsedRecords.push({
                plot, subPlot: String(obj.SUB_PLOT || ''), palmNo, month: mn, year: yr, round,
                date: String(obj.HARVEST_DATE || `${round === 1 ? '10' : '24'}/${pad2(mn)}/${yr}`),
                bunchWt: +wt.toFixed(2), nob: +nob.toFixed(2),
                looseFruit: parseFloat(obj.LOOSE_FRUIT_KG || 0) || 0,
                harvesterId: String(obj.HARVESTER_ID || 'IMP'),
                remarks: String(obj.REMARKS || '')
              });
            }
          }
        }

        uploadedBackupPayload = parsedRecords;
        uploadedBackupFileName = file.name;
        document.getElementById('yield-backup-drop-title').textContent = `Loaded: ${file.name} (${parsedRecords.length} harvest records)`;
        const pBox = document.getElementById('yield-backup-preview-box');
        const pTxt = document.getElementById('yield-backup-preview-text');
        if (pBox) pBox.style.display = 'block';
        if (pTxt) pTxt.textContent = `Detected ${isMatrix ? '12-Month Yield Matrix' : 'Row-Based Harvest Sheet'} format — ${parsedRecords.length} valid harvest record(s) ready to load into Trial ${currentCode} (${getPeriodDisplay()}).`;
      } catch (err) {
        console.error(err);
        showToast('Could not parse Excel file. Please use the Sample Excel template.');
      }
    };
    reader.readAsArrayBuffer(file);
  }

  // =========================================================================
  // MASTER RENDER & TAB SWITCHING
  // =========================================================================

  function setWorkspaceMode(mode) {
    activeWorkspaceMode = mode;
    document.querySelectorAll('[data-yr-mode]').forEach(btn => {
      const isAct = btn.getAttribute('data-yr-mode') === mode;
      btn.classList.toggle('active', isAct);
      btn.setAttribute('aria-selected', isAct ? 'true' : 'false');
    });

    const pEntry = document.getElementById('yr-panel-entry');
    const pEdit = document.getElementById('yr-panel-edit');
    const titleEl = document.getElementById('yr-workspace-title');
    if (pEntry) pEntry.style.display = mode === 'entry' ? 'block' : 'none';
    if (pEdit) pEdit.style.display = mode === 'edit' ? 'block' : 'none';
    if (titleEl) {
      titleEl.textContent = mode === 'entry' ? 'Data Entry On Yield Recording' : 'Editing Recorded Yield';
    }

    if (mode === 'entry') {
      renderRapidEntryGrid();
    } else {
      editMatrixDraft = buildEditMatrixDraftForMonth(activeEditMonthSlot);
      renderEditMatrixView();
    }
  }

  function setOutputTab(tab) {
    activeOutputTab = tab;
    document.querySelectorAll('[data-yr-output]').forEach(btn => {
      const isAct = btn.getAttribute('data-yr-output') === tab;
      btn.classList.toggle('active', isAct);
      btn.setAttribute('aria-selected', isAct ? 'true' : 'false');
    });
    document.getElementById('yr-output-panel-summary').style.display = tab === 'summary' ? 'block' : 'none';
    document.getElementById('yr-output-panel-matrix').style.display = tab === 'matrix' ? 'block' : 'none';
    document.getElementById('yr-output-panel-analytics').style.display = tab === 'analytics' ? 'block' : 'none';
    const levelSel = document.getElementById('output-summary-level');
    if (levelSel) levelSel.style.display = tab === 'summary' ? 'inline-block' : 'none';
  }

  function renderAll() {
    refreshHeaderAndControls();
    if (modals.rapidEntry && modals.rapidEntry.classList.contains('open')) {
      renderRapidEntryGrid();
    }
    if (modals.editMatrix && modals.editMatrix.classList.contains('open')) {
      renderEditMatrixView();
    }
    renderOutputAndAnalytics();
  }

  // =========================================================================
  // EVENT BINDINGS
  // =========================================================================

  function bindEvents() {
    // Close modals
    document.querySelectorAll('.modal-close-icon, .btn-modal-cancel').forEach(btn => {
      btn.addEventListener('click', () => closeModal(btn.closest('.modal-overlay')));
    });
    document.querySelectorAll('.modal-overlay').forEach(ov => {
      ov.addEventListener('click', (e) => { if (e.target === ov) closeModal(ov); });
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAllModals(); });

    // Trial selector in top header
    if (el.trialSelect) {
      el.trialSelect.addEventListener('change', async (e) => {
        currentCode = e.target.value;
        localStorage.setItem('reada_active_trial', currentCode);
        const t = getCurrentTrial();
        if (window.ReadaSync && t) {
          try { await window.ReadaSync.loadTrialDetails(t); } catch (_) {}
        }
        editMatrixDraft = null;
        activeEditPlotFilter = 'all';
        resetRapidEntryBuffer();
        renderAll();
        showToast(`Active Trial switched to ${currentCode}`);
      });
    }

    document.getElementById('btn-update-code-list')?.addEventListener('click', async () => {
      if (window.ReadaSync && typeof window.ReadaSync.fetchTrials === 'function') {
        try {
          const fresh = await window.ReadaSync.fetchTrials();
          if (fresh && fresh.length) trials = fresh;
        } catch (_) {}
      }
      renderAll();
      showToast('Trial Code list refreshed');
    });

    // Inline Period & Density controls
    const syncInlinePeriod = () => {
      const sm = Math.max(1, Math.min(12, Number(el.wsStartMn.value) || 4));
      const sy = Number(el.wsStartYr.value) || 2023;
      const calcEnd = calcEndPeriod(sm, sy);
      activePeriodStart = { mn: sm, yr: sy };
      activePeriodEnd = calcEnd;
      el.wsEndMn.value = calcEnd.mn;
      el.wsEndYr.value = calcEnd.yr;
      editMatrixDraft = null;
      resetRapidEntryBuffer();
      renderAll();
    };
    el.wsStartMn?.addEventListener('change', syncInlinePeriod);
    el.wsStartYr?.addEventListener('change', syncInlinePeriod);
    el.wsEndMn?.addEventListener('change', () => {
      activePeriodEnd.mn = Math.max(1, Math.min(12, Number(el.wsEndMn.value) || 3));
      renderAll();
    });
    el.wsEndYr?.addEventListener('change', () => {
      activePeriodEnd.yr = Number(el.wsEndYr.value) || 2024;
      renderAll();
    });
    el.wsDensityPha?.addEventListener('change', () => {
      const t = getCurrentTrial();
      if (t) {
        t._yieldPha = Number(el.wsDensityPha.value) || 138;
        persistTrialYieldStore(t);
        renderOutputAndAnalytics();
        showToast(`Updated Density (Pha) to ${t._yieldPha} palms/ha — FFB recalculated`);
      }
    });

    // Selection dialog Start Month auto-calculates End Month
    const syncModalEnd = () => {
      const sm = Math.max(1, Math.min(12, Number(document.getElementById('sel-period-start-mn').value) || 4));
      const sy = Number(document.getElementById('sel-period-start-yr').value) || 2023;
      const end = calcEndPeriod(sm, sy);
      document.getElementById('sel-period-end-mn').value = end.mn;
      document.getElementById('sel-period-end-yr').value = end.yr;
    };
    document.getElementById('sel-period-start-mn')?.addEventListener('change', syncModalEnd);
    document.getElementById('sel-period-start-yr')?.addEventListener('change', syncModalEnd);

    // Procedure buttons & Quick Pop-Out launchers
    document.getElementById('btn-new-round-entry')?.addEventListener('click', () => openSelectionDialog('entry'));
    document.getElementById('btn-edit-yield-data')?.addEventListener('click', () => openSelectionDialog('edit'));
    document.getElementById('btn-quick-open-entry-popout')?.addEventListener('click', () => openSelectionDialog('entry'));
    document.getElementById('btn-quick-open-edit-popout')?.addEventListener('click', () => openSelectionDialog('edit'));
    document.getElementById('btn-switch-period-dialog')?.addEventListener('click', () => openSelectionDialog('view'));
    document.getElementById('btn-palm-missing')?.addEventListener('click', openMissingPalmsModal);
    document.getElementById('btn-calc-annual-yield')?.addEventListener('click', openCalcModal);
    document.getElementById('btn-print-yield-report')?.addEventListener('click', openPrintModal);
    document.getElementById('btn-save-yield-export')?.addEventListener('click', openExportDialog);
    document.getElementById('btn-read-yield-backup')?.addEventListener('click', () => {
      uploadedBackupPayload = null;
      document.getElementById('yield-backup-drop-title').textContent = 'Click to Browse or Drag & Drop Excel File Here';
      document.getElementById('yield-backup-preview-box').style.display = 'none';
      const f = document.getElementById('yield-backup-file-upload');
      if (f) f.value = '';
      openModal(modals.backup);
    });
    document.getElementById('btn-delete-yield-data')?.addEventListener('click', () => {
      const t = getCurrentTrial();
      document.getElementById('delete-yield-msg').innerHTML =
        `Are you sure you want to permanently delete all yield recording data for Trial <strong>${t?.code}</strong> (Period <strong>${getPeriodDisplay()}</strong>)?`;
      openModal(modals.delete);
    });

    // Step 1 Confirm -> Close Step 1 & Pop Out Step 2 (Entry or Edit Matrix)!
    document.getElementById('btn-confirm-yield-selection')?.addEventListener('click', () => {
      currentCode = modalSelectedCode;
      localStorage.setItem('reada_active_trial', currentCode);
      activePeriodStart = {
        mn: Math.max(1, Math.min(12, Number(document.getElementById('sel-period-start-mn').value) || 4)),
        yr: Number(document.getElementById('sel-period-start-yr').value) || 2023
      };
      activePeriodEnd = {
        mn: Math.max(1, Math.min(12, Number(document.getElementById('sel-period-end-mn').value) || 3)),
        yr: Number(document.getElementById('sel-period-end-yr').value) || 2024
      };
      const t = getCurrentTrial();
      const phaVal = Number(document.getElementById('sel-density-pha')?.value);
      if (t && phaVal > 0) {
        t._yieldPha = phaVal;
        persistTrialYieldStore(t);
      }

      editMatrixDraft = null;
      activeEditMonthSlot = 1;
      activeEditPlotFilter = 'all';
      resetRapidEntryBuffer();
      closeModal(modals.selection);
      renderAll();

      if (selectionMode === 'entry') {
        openRapidEntryPopout();
      } else if (selectionMode === 'edit') {
        openEditMatrixPopout();
      } else {
        showToast(`Switched view to ${currentCode} (${getPeriodDisplay()})`);
      }
    });

    // Step 2A (Rapid Entry Pop-Out) navigation & controls
    const goBackFromEntry = () => {
      closeModal(modals.rapidEntry);
      openSelectionDialog('entry');
    };
    document.getElementById('btn-entry-back-step1')?.addEventListener('click', goBackFromEntry);
    document.getElementById('btn-entry-footer-back')?.addEventListener('click', goBackFromEntry);
    document.getElementById('btn-switch-to-edit-popout')?.addEventListener('click', () => {
      closeModal(modals.rapidEntry);
      openEditMatrixPopout();
    });

    document.getElementById('btn-start-rapid-entry')?.addEventListener('click', () => {
      const firstInp = document.querySelector('#tbody-rapid-entry input.yr-grid-input:not([readonly])');
      if (firstInp) firstInp.focus();
      showToast('Keyboard entry active — type values and press Enter to advance!');
    });

    document.querySelectorAll('input[name="yr-month-mode"], input[name="yr-round-mode"]').forEach(r => {
      r.addEventListener('change', () => renderRapidEntryGrid());
    });
    document.getElementById('yr-fixed-month')?.addEventListener('change', () => renderRapidEntryGrid());
    document.getElementById('yr-fixed-round')?.addEventListener('change', () => renderRapidEntryGrid());
    document.getElementById('btn-entry-add-row')?.addEventListener('click', () => appendRapidEntryRow(true));
    document.getElementById('btn-entry-clear-deleted')?.addEventListener('click', () => {
      rapidEntryRows = rapidEntryRows.filter(r => !r.del);
      if (rapidEntryRows.length === 0) resetRapidEntryBuffer();
      renderRapidEntryGrid();
    });
    document.getElementById('btn-entry-save-yes')?.addEventListener('click', () => saveRapidEntryData(true));
    document.getElementById('btn-entry-save-keep')?.addEventListener('click', () => saveRapidEntryData(false));
    document.getElementById('btn-entry-save-no')?.addEventListener('click', () => {
      resetRapidEntryBuffer();
      closeModal(modals.rapidEntry);
      showToast('Unsaved rapid entry rows discarded');
    });

    // Step 2B (Edit Matrix Pop-Out) navigation & controls
    const goBackFromEdit = () => {
      closeModal(modals.editMatrix);
      openSelectionDialog('edit');
    };
    document.getElementById('btn-edit-back-step1')?.addEventListener('click', goBackFromEdit);
    document.getElementById('btn-edit-footer-back')?.addEventListener('click', goBackFromEdit);
    document.getElementById('btn-switch-to-entry-popout')?.addEventListener('click', () => {
      closeModal(modals.editMatrix);
      openRapidEntryPopout();
    });

    document.getElementById('chk-enable-edit-plot-palm')?.addEventListener('change', renderEditMatrixView);
    document.getElementById('btn-edit-add-palm')?.addEventListener('click', () => handleAddEditMatrixPalmRow(true));
    document.getElementById('btn-edit-save-yes')?.addEventListener('click', () => saveEditMatrixMonth(false));
    document.getElementById('btn-edit-save-close')?.addEventListener('click', () => saveEditMatrixMonth(true));
    document.getElementById('btn-edit-save-no')?.addEventListener('click', () => {
      editMatrixDraft = buildEditMatrixDraftForMonth(activeEditMonthSlot);
      renderEditMatrixView();
      showToast('Reverted unsaved changes for this month');
    });

    // Section 3 output tabs & quick exports
    document.querySelectorAll('[data-yr-output]').forEach(btn => {
      btn.addEventListener('click', () => setOutputTab(btn.getAttribute('data-yr-output')));
    });
    document.getElementById('output-filter-plot')?.addEventListener('change', renderOutputAndAnalytics);
    document.getElementById('output-summary-level')?.addEventListener('change', renderOutputAndAnalytics);
    document.getElementById('matrix-metric-mode')?.addEventListener('change', renderOutputAndAnalytics);
    document.getElementById('chk-matrix-include-r3')?.addEventListener('change', renderOutputAndAnalytics);

    document.getElementById('btn-quick-export-xlsx')?.addEventListener('click', () => {
      const layout = activeOutputTab === 'matrix' ? 'matrix' : 'both';
      exportYieldFile('xlsx', layout);
    });
    document.getElementById('btn-quick-export-csv')?.addEventListener('click', () => {
      const layout = activeOutputTab === 'matrix' ? 'matrix' : 'summary';
      exportYieldFile('csv', layout);
    });

    // Modal Export buttons (Screenshot 4)
    document.getElementById('btn-confirm-export-xlsx')?.addEventListener('click', () => {
      const layout = document.querySelector('input[name="yield-export-layout"]:checked')?.value || 'both';
      exportYieldFile('xlsx', layout, exportSelectedCode, exportSelectedPeriod.start, exportSelectedPeriod.end);
      closeModal(modals.exportData);
    });
    document.getElementById('btn-confirm-export-csv')?.addEventListener('click', () => {
      const layout = document.querySelector('input[name="yield-export-layout"]:checked')?.value || 'summary';
      exportYieldFile('csv', layout === 'both' ? 'summary' : layout, exportSelectedCode, exportSelectedPeriod.start, exportSelectedPeriod.end);
      closeModal(modals.exportData);
    });

    // Calc modal buttons
    document.getElementById('btn-calc-export-xlsx')?.addEventListener('click', () => exportYieldFile('xlsx', 'summary'));
    document.getElementById('btn-commit-annual-yield')?.addEventListener('click', () => {
      const t = getCurrentTrial();
      if (!t) return;
      const agg = buildAggregatedPalmData(t);
      // Sync plot-level FFB summaries to Annual Plot Data localStorage
      try {
        const annKey = 'reada_annual_plot_data_' + t.code;
        const existing = JSON.parse(localStorage.getItem(annKey) || '{}');
        existing.ffb = agg.plots.map((pl, i) => ({
          rec: i + 1,
          plot: pl.plot,
          palms: pl.activePalms,
          bwt: pl.abwt,
          nob: pl.abno,
          palmYield: pl.bwtKgP,
          ffbYield: pl.ffb,
          bwtTotal: pl.bwtTot,
          bnoTotal: pl.bnoTot
        }));
        localStorage.setItem(annKey, JSON.stringify(existing));
      } catch (_) {}
      closeModal(modals.calc);
      showToast(`Synced ${agg.plots.length} plot FFB summaries into Annual Plot Data for ${t.code}`);
    });

    // Print modal buttons
    document.getElementById('btn-trigger-print')?.addEventListener('click', () => window.print());
    document.getElementById('btn-report-export-xlsx')?.addEventListener('click', () => exportYieldFile('xlsx', 'both'));

    // Missing Palms modal buttons
    document.getElementById('btn-add-missing-row')?.addEventListener('click', () => {
      missingDraft.push({
        rec: missingDraft.length + 1,
        plot: 1,
        subPlot: '',
        palmNo: '1',
        censusDate: new Date().toLocaleDateString('en-GB'),
        status: 'Dead / Missing',
        replaced: 'No',
        del: false
      });
      renderMissingPalmsTable();
    });
    document.getElementById('btn-save-missing-palms')?.addEventListener('click', () => {
      const t = getCurrentTrial();
      if (!t) return;
      t.missingPalms = missingDraft.filter(m => !m.del && String(m.palmNo).trim() !== '').map((m, i) => ({
        rec: i + 1,
        plot: Number(m.plot) || 1,
        subPlot: m.subPlot || '',
        palmNo: String(m.palmNo).trim(),
        censusDate: m.censusDate || '',
        status: m.status || 'Missing',
        replaced: m.replaced || 'No'
      }));
      persistTrialYieldStore(t);
      editMatrixDraft = null;
      closeModal(modals.missing);
      renderAll();
      showToast(`Saved ${t.missingPalms.length} missing palm census record(s)`);
    });

    // Backup Excel drag & drop
    document.getElementById('btn-download-yield-backup-sample')?.addEventListener('click', downloadSampleExcel);
    const bInput = document.getElementById('yield-backup-file-upload');
    if (bInput) {
      bInput.addEventListener('change', (e) => {
        if (e.target.files?.[0]) processBackupExcelFile(e.target.files[0]);
      });
    }
    const bZone = document.getElementById('yield-backup-drop-zone');
    if (bZone) {
      bZone.addEventListener('dragover', (e) => { e.preventDefault(); bZone.classList.add('dragover'); });
      bZone.addEventListener('dragleave', () => bZone.classList.remove('dragover'));
      bZone.addEventListener('drop', (e) => {
        e.preventDefault();
        bZone.classList.remove('dragover');
        if (e.dataTransfer?.files?.[0]) processBackupExcelFile(e.dataTransfer.files[0]);
      });
    }
    document.getElementById('btn-start-replace-yield-backup')?.addEventListener('click', () => {
      const t = getCurrentTrial();
      if (!t || !uploadedBackupPayload || uploadedBackupPayload.length === 0) {
        showToast('Please upload a valid Excel (.xlsx / .xls / .csv) file first.');
        return;
      }
      const bucket = getActivePeriodBucket(t);
      bucket.records = uploadedBackupPayload;
      persistTrialYieldStore(t);
      editMatrixDraft = null;
      closeModal(modals.backup);
      renderAll();
      showToast(`Restored ${bucket.records.length} yield records from ${uploadedBackupFileName}`);
    });

    // Delete confirm
    document.getElementById('btn-confirm-delete-yield')?.addEventListener('click', () => {
      const t = getCurrentTrial();
      if (!t) return;
      const bucket = getActivePeriodBucket(t);
      bucket.records = [];
      persistTrialYieldStore(t);
      editMatrixDraft = null;
      closeModal(modals.delete);
      renderAll();
      showToast(`Deleted yield recording data for ${t.code} (${getPeriodDisplay()})`);
    });
  }

  // =========================================================================
  // INITIALIZATION
  // =========================================================================

  async function init() {
    if (window.ReadaSync && typeof window.ReadaSync.fetchTrials === 'function') {
      try {
        const fetched = await window.ReadaSync.fetchTrials();
        if (fetched && fetched.length > 0) {
          trials = fetched;
          if (!trials.find(t => t.code === currentCode)) {
            currentCode = trials[0].code;
          }
        }
      } catch (e) {
        console.warn('ReadaSync fetch error on init:', e);
      }
    }

    const t = getCurrentTrial();
    if (window.ReadaSync && t) {
      try { await window.ReadaSync.loadTrialDetails(t); } catch (_) {}
    }

    if (t) ensureTrialYieldStore(t);
    populateFixedMonthDropdown();
    resetRapidEntryBuffer();
    bindEvents();
    renderAll();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
