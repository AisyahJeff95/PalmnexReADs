/**
 * PalmnexReaDS — Bunch Analysis Program Controller (DATABUNC.DBF / ACFSDATA.DBF)
 * Physical bunch dissection, Fruit-to-Bunch (FTB%), Mesocarp-to-Fruit (MTF%),
 * Kernel-to-Bunch (KTB%), Lab Oil-to-Bunch (OTB%), and Mill Oil Extraction Rate (OER%).
 */

(function () {
  'use strict';

  let trials = window.READA_TRIALS || [];
  let currentCode = localStorage.getItem('reada_active_trial') || 'DTP1';
  let activeYear = 1997;
  let activePlotFilter = 'all';
  let activeFruitFilter = 'all';
  let selectedTrialForFind = currentCode;
  let editorWorkingRows = [];
  let uploadedBackupRows = null;
  let uploadedBackupFileName = '';

  // Configurable MPOB Bunch Extraction Coefficients
  let settings = {
    otwm: 50.0,               // Oil-to-Wet-Mesocarp (%)
    fruitSpikeletRatio: 0.95, // Fruit weight fraction of spikelets
    millFactor: 0.855         // Standard MPOB Lab OTB -> Mill OER conversion
  };

  try {
    const savedSettings = localStorage.getItem('reada_bunch_settings');
    if (savedSettings) {
      settings = Object.assign(settings, JSON.parse(savedSettings));
    }
  } catch (e) {}

  const el = {
    trialSelect: document.getElementById('select-working-trial'),
    btnUpdateCodeList: document.getElementById('btn-update-code-list'),
    statTrialCode: document.getElementById('stat-trial-code'),
    statEstate: document.getElementById('stat-estate'),
    statSamplingYear: document.getElementById('stat-sampling-year'),
    statRecordsCount: document.getElementById('stat-records-count'),
    statMeanFtb: document.getElementById('stat-mean-ftb'),
    statMeanOer: document.getElementById('stat-mean-oer'),
    activeSummaryTrial: document.getElementById('active-summary-trial'),
    activeSummaryYear: document.getElementById('active-summary-year'),
    summaryFilterPlot: document.getElementById('summary-filter-plot'),
    summaryFilterFruit: document.getElementById('summary-filter-fruit'),
    tbodySummary: document.getElementById('tbody-bunch-summary'),
    tfootSummary: document.getElementById('tfoot-bunch-summary'),
    toast: document.getElementById('toast'),
    toastMsg: document.getElementById('toast-msg')
  };

  const modals = {
    find: document.getElementById('modal-bunch-find'),
    editor: document.getElementById('modal-bunch-editor'),
    settings: document.getElementById('modal-bunch-settings'),
    calc: document.getElementById('modal-bunch-calc'),
    print: document.getElementById('modal-bunch-print'),
    exportCsv: document.getElementById('modal-bunch-export'),
    readBackup: document.getElementById('modal-bunch-read-backup'),
    deleteData: document.getElementById('modal-bunch-delete')
  };

  // ================= Helpers & Computation =================

  function showToast(message) {
    if (!el.toast || !el.toastMsg) return;
    el.toastMsg.textContent = message;
    el.toast.classList.add('show');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => el.toast.classList.remove('show'), 3200);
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

  function getDefaultBunchRecords(trialCode) {
    // Deterministic slight variation per trial code for realistic agronomic datasets
    const hash = (trialCode || 'DTP1').split('').reduce((a, c) => a + c.charCodeAt(0), 0);
    const delta = ((hash % 7) - 3) * 0.4;
    return [
      { plot: 1, palm: 1, fruitType: 'Tenera', bwt: +(18.5 + delta).toFixed(1), stkwt: 2.1, spkwt: +(12.6 + delta * 0.6).toFixed(1), ffwt: 280.0, fnwt: 42.0, kwt: 18.5, wetmeso: 218.0 },
      { plot: 1, palm: 2, fruitType: 'Tenera', bwt: +(16.8 + delta).toFixed(1), stkwt: 1.8, spkwt: +(11.4 + delta * 0.6).toFixed(1), ffwt: 265.0, fnwt: 40.5, kwt: 17.4, wetmeso: 205.0 },
      { plot: 2, palm: 1, fruitType: 'Tenera', bwt: +(21.0 + delta).toFixed(1), stkwt: 2.4, spkwt: +(14.4 + delta * 0.6).toFixed(1), ffwt: 310.0, fnwt: 46.0, kwt: 21.0, wetmeso: 242.0 },
      { plot: 2, palm: 2, fruitType: 'Tenera', bwt: +(19.4 + delta).toFixed(1), stkwt: 2.2, spkwt: +(13.1 + delta * 0.6).toFixed(1), ffwt: 295.0, fnwt: 44.5, kwt: 19.8, wetmeso: 229.0 },
      { plot: 3, palm: 1, fruitType: 'Tenera', bwt: +(20.2 + delta).toFixed(1), stkwt: 2.3, spkwt: +(13.8 + delta * 0.6).toFixed(1), ffwt: 302.0, fnwt: 45.0, kwt: 20.5, wetmeso: 236.0 },
      { plot: 3, palm: 2, fruitType: 'Dura',   bwt: +(24.5 + delta).toFixed(1), stkwt: 2.9, spkwt: +(16.0 + delta * 0.6).toFixed(1), ffwt: 340.0, fnwt: 128.0, kwt: 24.5, wetmeso: 192.0 }
    ];
  }

  function getCurrentTrial() {
    if (!trials || trials.length === 0) return null;
    let found = trials.find(t => t.code === currentCode);
    if (!found) found = trials[0];
    ensureTrialBunchData(found);
    return found;
  }

  function ensureTrialBunchData(trial) {
    if (!trial) return;
    const key = 'reada_bunch_analysis_' + trial.code;
    if (!trial.bunchAnalysisData) {
      try {
        const stored = localStorage.getItem(key);
        if (stored) {
          const parsed = JSON.parse(stored);
          if (parsed && Array.isArray(parsed.records)) {
            trial.bunchAnalysisData = parsed;
            return;
          }
        }
      } catch (e) {}
      trial.bunchAnalysisData = {
        year: trial.plantingYear ? Math.min(new Date().getFullYear(), Math.max(1997, Number(trial.plantingYear) + 6)) : 1997,
        date: '1997-08-15',
        records: getDefaultBunchRecords(trial.code)
      };
    }
  }

  function persistTrialBunchData(trial) {
    if (!trial || !trial.bunchAnalysisData) return;
    try {
      localStorage.setItem('reada_bunch_analysis_' + trial.code, JSON.stringify(trial.bunchAnalysisData));
    } catch (e) {
      console.warn('Could not save bunch analysis data to localStorage:', e);
    }
  }

  function computeBunchMetrics(row) {
    const bwt = Number(row.bwt) || 0;
    const spkwt = Number(row.spkwt) || 0;
    const ffwt = Number(row.ffwt) || 0;
    const kwt = Number(row.kwt) || 0;
    const wetmeso = Number(row.wetmeso) || 0;

    // FTB% = Fruit-to-Bunch (%)
    const ftb = bwt > 0 ? Math.min(95, (spkwt * settings.fruitSpikeletRatio / bwt) * 100) : 0;
    // MTF% = Mesocarp-to-Fruit (%)
    const mtf = ffwt > 0 ? Math.min(98, (wetmeso / ffwt) * 100) : 0;
    // KTF% = Kernel-to-Fruit (%)
    const ktf = ffwt > 0 ? Math.min(40, (kwt / ffwt) * 100) : 0;
    // KTB% = Kernel-to-Bunch (%)
    const ktb = (ftb * ktf) / 100;
    // Lab OTB% = Oil-to-Bunch (%)
    const otb = (ftb / 100) * (mtf / 100) * settings.otwm;
    // Mill OER% = Estimated Mill Oil Extraction Rate (%)
    const oer = otb * settings.millFactor;

    return {
      ftb: +ftb.toFixed(1),
      mtf: +mtf.toFixed(1),
      ktf: +ktf.toFixed(1),
      ktb: +ktb.toFixed(2),
      otb: +otb.toFixed(2),
      oer: +oer.toFixed(2)
    };
  }

  function getFruitBadgeHtml(fruitType) {
    const ft = (fruitType || 'Tenera').trim();
    if (ft.toLowerCase() === 'dura') return `<span class="badge-fruit-dura">Dura</span>`;
    if (ft.toLowerCase() === 'pisifera') return `<span class="badge-fruit-pisifera">Pisifera</span>`;
    return `<span class="badge-fruit-tenera">Tenera</span>`;
  }

  // ================= Rendering =================

  function populateTrialDropdown() {
    if (!el.trialSelect) return;
    el.trialSelect.innerHTML = '';
    trials.forEach(t => {
      const opt = document.createElement('option');
      opt.value = t.code;
      opt.textContent = `${t.code} — ${t.estate || 'MPOB Station'} (${t.plantingYear || 'N/A'})`;
      if (t.code === currentCode) opt.selected = true;
      el.trialSelect.appendChild(opt);
    });
  }

  function populatePlotFilter(records) {
    if (!el.summaryFilterPlot) return;
    const prev = activePlotFilter;
    const plots = Array.from(new Set(records.map(r => Number(r.plot)).filter(n => !isNaN(n)))).sort((a, b) => a - b);
    el.summaryFilterPlot.innerHTML = '<option value="all">All Plots</option>';
    plots.forEach(p => {
      const opt = document.createElement('option');
      opt.value = String(p);
      opt.textContent = `Plot ${p}`;
      if (String(p) === prev) opt.selected = true;
      el.summaryFilterPlot.appendChild(opt);
    });
    if (prev !== 'all' && !plots.includes(Number(prev))) {
      activePlotFilter = 'all';
    }
  }

  function renderAll() {
    const trial = getCurrentTrial();
    if (!trial) return;

    const data = trial.bunchAnalysisData;
    const records = data.records || [];
    activeYear = data.year || 1997;

    if (el.statTrialCode) el.statTrialCode.textContent = trial.code;
    if (el.statEstate) el.statEstate.textContent = trial.estate || 'MPOB Station';
    if (el.statSamplingYear) el.statSamplingYear.textContent = activeYear;
    if (el.activeSummaryTrial) el.activeSummaryTrial.textContent = trial.code;
    if (el.activeSummaryYear) el.activeSummaryYear.textContent = activeYear;

    populatePlotFilter(records);

    // Overall stats
    const allComputed = records.map(computeBunchMetrics);
    const count = records.length;
    const meanFtb = count ? (allComputed.reduce((s, m) => s + m.ftb, 0) / count) : 0;
    const meanOer = count ? (allComputed.reduce((s, m) => s + m.oer, 0) / count) : 0;

    if (el.statRecordsCount) el.statRecordsCount.textContent = count;
    if (el.statMeanFtb) el.statMeanFtb.textContent = count ? `${meanFtb.toFixed(1)}%` : '—';
    if (el.statMeanOer) el.statMeanOer.textContent = count ? `${meanOer.toFixed(2)}%` : '—';

    renderSummaryTable(records);
  }

  function renderSummaryTable(allRecords) {
    if (!el.tbodySummary || !el.tfootSummary) return;

    const filtered = allRecords.filter(r => {
      if (activePlotFilter !== 'all' && String(r.plot) !== String(activePlotFilter)) return false;
      if (activeFruitFilter !== 'all' && (r.fruitType || 'Tenera').toLowerCase() !== activeFruitFilter.toLowerCase()) return false;
      return true;
    });

    if (filtered.length === 0) {
      el.tbodySummary.innerHTML = `
        <tr>
          <td colspan="16" style="text-align: center; padding: 28px; color: var(--text-muted);">
            No bunch analysis records match the current selection. Click <strong>Open Bunch Editor</strong> or <strong>New Bunch Analysis Data Entry</strong> to add samples.
          </td>
        </tr>
      `;
      el.tfootSummary.innerHTML = '';
      return;
    }

    let sumBwt = 0, sumStk = 0, sumSpk = 0, sumFf = 0, sumFn = 0, sumK = 0, sumMeso = 0;
    let sumFtb = 0, sumMtf = 0, sumKtb = 0, sumOtb = 0, sumOer = 0;

    el.tbodySummary.innerHTML = filtered.map((r, idx) => {
      const m = computeBunchMetrics(r);
      sumBwt += Number(r.bwt) || 0;
      sumStk += Number(r.stkwt) || 0;
      sumSpk += Number(r.spkwt) || 0;
      sumFf += Number(r.ffwt) || 0;
      sumFn += Number(r.fnwt) || 0;
      sumK += Number(r.kwt) || 0;
      sumMeso += Number(r.wetmeso) || 0;
      sumFtb += m.ftb;
      sumMtf += m.mtf;
      sumKtb += m.ktb;
      sumOtb += m.otb;
      sumOer += m.oer;

      return `
        <tr>
          <td style="color: var(--text-faint); font-family: var(--font-mono);">${idx + 1}</td>
          <td style="font-weight: 700;">Plot ${r.plot}</td>
          <td style="font-family: var(--font-mono);">${r.palm}</td>
          <td>${getFruitBadgeHtml(r.fruitType)}</td>
          <td style="text-align: right; font-family: var(--font-mono);">${Number(r.bwt).toFixed(1)}</td>
          <td style="text-align: right; font-family: var(--font-mono);">${Number(r.stkwt).toFixed(1)}</td>
          <td style="text-align: right; font-family: var(--font-mono);">${Number(r.spkwt).toFixed(1)}</td>
          <td style="text-align: right; font-family: var(--font-mono);">${Number(r.ffwt).toFixed(1)}</td>
          <td style="text-align: right; font-family: var(--font-mono);">${Number(r.fnwt).toFixed(1)}</td>
          <td style="text-align: right; font-family: var(--font-mono);">${Number(r.kwt).toFixed(1)}</td>
          <td style="text-align: right; font-family: var(--font-mono);">${Number(r.wetmeso).toFixed(1)}</td>
          <td class="summary-calc-col">${m.ftb.toFixed(1)}%</td>
          <td class="summary-calc-col">${m.mtf.toFixed(1)}%</td>
          <td class="summary-calc-col">${m.ktb.toFixed(2)}%</td>
          <td class="summary-calc-col highlight-col">${m.otb.toFixed(2)}%</td>
          <td class="summary-calc-col highlight-col">${m.oer.toFixed(2)}%</td>
        </tr>
      `;
    }).join('');

    const n = filtered.length;
    el.tfootSummary.innerHTML = `
      <tr class="table-footer-stat">
        <td colspan="4" style="text-align: left; padding-left: 12px;">MEAN (${n} BUNCHES)</td>
        <td style="text-align: right; font-family: var(--font-mono);">${(sumBwt / n).toFixed(1)}</td>
        <td style="text-align: right; font-family: var(--font-mono);">${(sumStk / n).toFixed(1)}</td>
        <td style="text-align: right; font-family: var(--font-mono);">${(sumSpk / n).toFixed(1)}</td>
        <td style="text-align: right; font-family: var(--font-mono);">${(sumFf / n).toFixed(1)}</td>
        <td style="text-align: right; font-family: var(--font-mono);">${(sumFn / n).toFixed(1)}</td>
        <td style="text-align: right; font-family: var(--font-mono);">${(sumK / n).toFixed(1)}</td>
        <td style="text-align: right; font-family: var(--font-mono);">${(sumMeso / n).toFixed(1)}</td>
        <td style="text-align: right; font-family: var(--font-mono);">${(sumFtb / n).toFixed(1)}%</td>
        <td style="text-align: right; font-family: var(--font-mono);">${(sumMtf / n).toFixed(1)}%</td>
        <td style="text-align: right; font-family: var(--font-mono);">${(sumKtb / n).toFixed(2)}%</td>
        <td style="text-align: right; font-family: var(--font-mono); color: var(--brand-green);">${(sumOtb / n).toFixed(2)}%</td>
        <td style="text-align: right; font-family: var(--font-mono); color: var(--brand-green);">${(sumOer / n).toFixed(2)}%</td>
      </tr>
    `;
  }

  // ================= Modal 1: Find Trial / Year =================

  function openFindModal(mode) {
    selectedTrialForFind = currentCode;
    const titleEl = document.getElementById('bunch-selection-title');
    if (titleEl) {
      titleEl.textContent = mode === 'new'
        ? 'New Bunch Analysis Data Entry — Select Trial & Year'
        : 'Edit Bunch Analysis Data — Select Trial & Year';
    }

    const trial = getCurrentTrial();
    const yearInput = document.getElementById('bunch-find-year');
    const dateInput = document.getElementById('bunch-find-date');
    if (yearInput && trial) yearInput.value = trial.bunchAnalysisData.year || 1997;
    if (dateInput && trial) dateInput.value = trial.bunchAnalysisData.date || '1997-08-15';

    const tbody = document.getElementById('bunch-find-trials-tbody');
    if (tbody) {
      tbody.innerHTML = trials.map(t => {
        const isSel = t.code === selectedTrialForFind;
        return `
          <tr data-code="${t.code}" style="cursor: pointer; ${isSel ? 'background-color: var(--brand-green-bg); font-weight: 700;' : ''}">
            <td style="${isSel ? 'color: var(--brand-green);' : ''}">${t.code}</td>
            <td>${t.estate || 'MPOB Station'}</td>
          </tr>
        `;
      }).join('');

      tbody.querySelectorAll('tr').forEach(tr => {
        tr.addEventListener('click', () => {
          selectedTrialForFind = tr.getAttribute('data-code');
          tbody.querySelectorAll('tr').forEach(r => {
            r.style.backgroundColor = '';
            r.style.fontWeight = '';
            if (r.firstElementChild) r.firstElementChild.style.color = '';
          });
          tr.style.backgroundColor = 'var(--brand-green-bg)';
          tr.style.fontWeight = '700';
          if (tr.firstElementChild) tr.firstElementChild.style.color = 'var(--brand-green)';
        });
      });
    }

    openModal(modals.find);
  }

  function handleConfirmFind() {
    currentCode = selectedTrialForFind;
    localStorage.setItem('reada_active_trial', currentCode);
    if (el.trialSelect) el.trialSelect.value = currentCode;

    const trial = getCurrentTrial();
    const yr = Number(document.getElementById('bunch-find-year')?.value) || 1997;
    const dt = document.getElementById('bunch-find-date')?.value || `${yr}-08-15`;
    if (trial) {
      trial.bunchAnalysisData.year = yr;
      trial.bunchAnalysisData.date = dt;
    }

    closeModal(modals.find);
    openBunchEditor();
  }

  // ================= Modal 2: Interactive Grid Editor =================

  function openBunchEditor() {
    const trial = getCurrentTrial();
    if (!trial) return;

    editorWorkingRows = (trial.bunchAnalysisData.records || []).map(r => Object.assign({}, r));
    if (editorWorkingRows.length === 0) {
      editorWorkingRows.push({ plot: 1, palm: 1, fruitType: 'Tenera', bwt: 18.5, stkwt: 2.1, spkwt: 12.6, ffwt: 280.0, fnwt: 42.0, kwt: 18.5, wetmeso: 218.0 });
    }

    const badge = document.getElementById('badge-editor-trial-year');
    if (badge) badge.textContent = `${trial.code} · ${trial.bunchAnalysisData.year}`;
    const lblTrial = document.getElementById('editor-trial-label');
    if (lblTrial) lblTrial.textContent = trial.code;
    const lblYear = document.getElementById('editor-year-label');
    if (lblYear) lblYear.textContent = trial.bunchAnalysisData.year;

    renderEditorTable();
    openModal(modals.editor);
  }

  function renderEditorTable() {
    const tbody = document.getElementById('tbody-bunch-editor');
    if (!tbody) return;

    tbody.innerHTML = editorWorkingRows.map((r, i) => {
      const m = computeBunchMetrics(r);
      return `
        <tr data-row-idx="${i}">
          <td><input type="number" class="bunch-input-cell" data-field="plot" value="${r.plot}" min="1" max="200" style="width: 52px; text-align: center;"></td>
          <td><input type="number" class="bunch-input-cell" data-field="palm" value="${r.palm}" min="1" max="100" style="width: 52px; text-align: center;"></td>
          <td>
            <select class="bunch-select-cell" data-field="fruitType">
              <option value="Tenera" ${r.fruitType === 'Tenera' ? 'selected' : ''}>Tenera</option>
              <option value="Dura" ${r.fruitType === 'Dura' ? 'selected' : ''}>Dura</option>
              <option value="Pisifera" ${r.fruitType === 'Pisifera' ? 'selected' : ''}>Pisifera</option>
            </select>
          </td>
          <td><input type="number" step="0.1" class="bunch-input-cell" data-field="bwt" value="${r.bwt}"></td>
          <td><input type="number" step="0.1" class="bunch-input-cell" data-field="stkwt" value="${r.stkwt}"></td>
          <td><input type="number" step="0.1" class="bunch-input-cell" data-field="spkwt" value="${r.spkwt}"></td>
          <td><input type="number" step="0.5" class="bunch-input-cell" data-field="ffwt" value="${r.ffwt}"></td>
          <td><input type="number" step="0.5" class="bunch-input-cell" data-field="fnwt" value="${r.fnwt}"></td>
          <td><input type="number" step="0.5" class="bunch-input-cell" data-field="kwt" value="${r.kwt}"></td>
          <td><input type="number" step="0.5" class="bunch-input-cell" data-field="wetmeso" value="${r.wetmeso}"></td>
          <td class="summary-calc-col" data-calc="ftb">${m.ftb.toFixed(1)}%</td>
          <td class="summary-calc-col" data-calc="mtf">${m.mtf.toFixed(1)}%</td>
          <td class="summary-calc-col highlight-col" data-calc="oer">${m.oer.toFixed(2)}%</td>
          <td style="text-align: center;">
            <button type="button" class="btn-del-editor-row" data-idx="${i}" title="Remove row" style="border: none; background: transparent; color: var(--danger); cursor: pointer; font-weight: 700; font-size: 1rem;">&times;</button>
          </td>
        </tr>
      `;
    }).join('');

    tbody.querySelectorAll('input, select').forEach(inp => {
      inp.addEventListener('input', handleEditorCellChange);
      inp.addEventListener('change', handleEditorCellChange);
    });

    tbody.querySelectorAll('.btn-del-editor-row').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-idx'));
        editorWorkingRows.splice(idx, 1);
        renderEditorTable();
      });
    });

    updateEditorHeaderStats();
  }

  function handleEditorCellChange(e) {
    const tr = e.target.closest('tr');
    if (!tr) return;
    const idx = Number(tr.getAttribute('data-row-idx'));
    const field = e.target.getAttribute('data-field');
    if (!editorWorkingRows[idx]) return;

    editorWorkingRows[idx][field] = field === 'fruitType' ? e.target.value : (parseFloat(e.target.value) || 0);
    const m = computeBunchMetrics(editorWorkingRows[idx]);

    const ftbCell = tr.querySelector('[data-calc="ftb"]');
    const mtfCell = tr.querySelector('[data-calc="mtf"]');
    const oerCell = tr.querySelector('[data-calc="oer"]');
    if (ftbCell) ftbCell.textContent = `${m.ftb.toFixed(1)}%`;
    if (mtfCell) mtfCell.textContent = `${m.mtf.toFixed(1)}%`;
    if (oerCell) oerCell.textContent = `${m.oer.toFixed(2)}%`;

    updateEditorHeaderStats();
  }

  function updateEditorHeaderStats() {
    const n = editorWorkingRows.length;
    const computed = editorWorkingRows.map(computeBunchMetrics);
    const meanFtb = n ? computed.reduce((s, m) => s + m.ftb, 0) / n : 0;
    const meanOer = n ? computed.reduce((s, m) => s + m.oer, 0) / n : 0;

    const ftbEl = document.getElementById('editor-mean-ftb');
    const oerEl = document.getElementById('editor-mean-oer');
    if (ftbEl) ftbEl.textContent = `${meanFtb.toFixed(1)}%`;
    if (oerEl) oerEl.textContent = `${meanOer.toFixed(2)}%`;
  }

  function handleAddEditorRow() {
    const last = editorWorkingRows[editorWorkingRows.length - 1];
    const nextPlot = last ? Number(last.plot) : 1;
    const nextPalm = last ? Number(last.palm) + 1 : 1;
    editorWorkingRows.push({
      plot: nextPlot,
      palm: nextPalm,
      fruitType: 'Tenera',
      bwt: 19.0,
      stkwt: 2.1,
      spkwt: 12.9,
      ffwt: 285.0,
      fnwt: 43.0,
      kwt: 19.0,
      wetmeso: 220.0
    });
    renderEditorTable();
  }

  function handleSaveEditor() {
    const trial = getCurrentTrial();
    if (!trial) return;
    trial.bunchAnalysisData.records = editorWorkingRows.map(r => Object.assign({}, r));
    persistTrialBunchData(trial);
    closeModal(modals.editor);
    renderAll();
    showToast(`Saved ${trial.bunchAnalysisData.records.length} bunch analysis records for Trial ${trial.code}`);
  }

  // ================= Modal 3: Settings =================

  function openSettingsModal() {
    const otwm = document.getElementById('setting-otwm');
    const fsr = document.getElementById('setting-fruit-spikelet-ratio');
    const mf = document.getElementById('setting-mill-factor');
    if (otwm) otwm.value = settings.otwm;
    if (fsr) fsr.value = settings.fruitSpikeletRatio;
    if (mf) mf.value = settings.millFactor;
    openModal(modals.settings);
  }

  function handleSaveSettings() {
    settings.otwm = parseFloat(document.getElementById('setting-otwm')?.value) || 50.0;
    settings.fruitSpikeletRatio = parseFloat(document.getElementById('setting-fruit-spikelet-ratio')?.value) || 0.95;
    settings.millFactor = parseFloat(document.getElementById('setting-mill-factor')?.value) || 0.855;
    try {
      localStorage.setItem('reada_bunch_settings', JSON.stringify(settings));
    } catch (e) {}
    closeModal(modals.settings);
    renderAll();
    showToast('Updated MPOB extraction coefficients and recalculated OER%');
  }

  // ================= Modal 4: Calculate Summary =================

  function openCalcModal() {
    const trial = getCurrentTrial();
    if (!trial) return;
    const records = trial.bunchAnalysisData.records || [];
    const n = records.length;

    const computed = records.map(r => Object.assign({}, r, computeBunchMetrics(r)));
    const avg = (fn) => n ? computed.reduce((s, x) => s + fn(x), 0) / n : 0;

    document.getElementById('calc-res-ftb').textContent = `${avg(x => x.ftb).toFixed(1)}%`;
    document.getElementById('calc-res-mtf').textContent = `${avg(x => x.mtf).toFixed(1)}%`;
    document.getElementById('calc-res-ktb').textContent = `${avg(x => x.ktb).toFixed(2)}%`;
    document.getElementById('calc-res-oer').textContent = `${avg(x => x.oer).toFixed(2)}%`;

    // Group by plot
    const byPlot = new Map();
    computed.forEach(row => {
      const p = Number(row.plot) || 1;
      if (!byPlot.has(p)) byPlot.set(p, []);
      byPlot.get(p).push(row);
    });

    const tbody = document.getElementById('tbody-bunch-calc-plots');
    if (tbody) {
      const plots = Array.from(byPlot.keys()).sort((a, b) => a - b);
      tbody.innerHTML = plots.map(p => {
        const rows = byPlot.get(p);
        const cnt = rows.length;
        const pAvg = (fn) => rows.reduce((s, x) => s + fn(x), 0) / cnt;
        return `
          <tr>
            <td style="font-weight: 700;">Plot ${p}</td>
            <td style="text-align: right; font-family: var(--font-mono);">${cnt}</td>
            <td style="text-align: right; font-family: var(--font-mono);">${pAvg(x => Number(x.bwt)).toFixed(1)}</td>
            <td style="text-align: right; font-family: var(--font-mono);">${pAvg(x => x.ftb).toFixed(1)}%</td>
            <td style="text-align: right; font-family: var(--font-mono);">${pAvg(x => x.mtf).toFixed(1)}%</td>
            <td style="text-align: right; font-family: var(--font-mono);">${pAvg(x => x.ktf).toFixed(1)}%</td>
            <td style="text-align: right; font-family: var(--font-mono);">${pAvg(x => x.ktb).toFixed(2)}%</td>
            <td style="text-align: right; font-family: var(--font-mono);">${pAvg(x => x.otb).toFixed(2)}%</td>
            <td style="text-align: right; font-family: var(--font-mono); font-weight: 700; color: var(--brand-green);">${pAvg(x => x.oer).toFixed(2)}%</td>
          </tr>
        `;
      }).join('');
    }

    openModal(modals.calc);
  }

  // ================= Modal 5: Print Report =================

  function openPrintModal() {
    const trial = getCurrentTrial();
    if (!trial) return;
    const records = trial.bunchAnalysisData.records || [];
    const n = records.length;
    const computed = records.map(r => Object.assign({}, r, computeBunchMetrics(r)));
    const avg = (fn) => n ? computed.reduce((s, x) => s + fn(x), 0) / n : 0;

    document.getElementById('print-trial-code').textContent = trial.code;
    document.getElementById('print-estate').textContent = trial.estate || 'MPOB Station';
    document.getElementById('print-year').textContent = trial.bunchAnalysisData.year || 1997;
    document.getElementById('print-generated-on').textContent = `Generated: ${new Date().toLocaleDateString('en-MY')}`;

    document.getElementById('print-stat-bwt').textContent = `${avg(x => Number(x.bwt)).toFixed(1)} kg`;
    document.getElementById('print-stat-ftb').textContent = `${avg(x => x.ftb).toFixed(1)}%`;
    document.getElementById('print-stat-mtf').textContent = `${avg(x => x.mtf).toFixed(1)}%`;
    document.getElementById('print-stat-oer').textContent = `${avg(x => x.oer).toFixed(2)}%`;

    const tbody = document.getElementById('tbody-print-bunch');
    if (tbody) {
      tbody.innerHTML = computed.map(r => `
        <tr style="border-bottom: 1px solid #e2e8f0;">
          <td style="padding: 5px 6px;">Plot ${r.plot}</td>
          <td style="padding: 5px 6px;">${r.palm}</td>
          <td style="padding: 5px 6px;">${r.fruitType}</td>
          <td style="padding: 5px 6px; text-align: right;">${Number(r.bwt).toFixed(1)}</td>
          <td style="padding: 5px 6px; text-align: right;">${Number(r.stkwt).toFixed(1)}</td>
          <td style="padding: 5px 6px; text-align: right;">${Number(r.spkwt).toFixed(1)}</td>
          <td style="padding: 5px 6px; text-align: right;">${Number(r.ffwt).toFixed(1)}</td>
          <td style="padding: 5px 6px; text-align: right;">${Number(r.fnwt).toFixed(1)}</td>
          <td style="padding: 5px 6px; text-align: right;">${Number(r.kwt).toFixed(1)}</td>
          <td style="padding: 5px 6px; text-align: right;">${r.ftb.toFixed(1)}%</td>
          <td style="padding: 5px 6px; text-align: right;">${r.mtf.toFixed(1)}%</td>
          <td style="padding: 5px 6px; text-align: right;">${r.otb.toFixed(2)}%</td>
          <td style="padding: 5px 6px; text-align: right; font-weight: 700; color: #15803d;">${r.oer.toFixed(2)}%</td>
        </tr>
      `).join('');
    }

    openModal(modals.print);
  }

  // ================= Modal 6: CSV Export =================

  function handleConfirmExportCsv() {
    const trial = getCurrentTrial();
    if (!trial) return;
    const scope = document.querySelector('input[name="export-bunch-scope"]:checked')?.value || 'full';
    const records = trial.bunchAnalysisData.records || [];

    const headers = scope === 'raw'
      ? ['PLOT_NO', 'PALM_NO', 'FRUIT_TYPE', 'BWT_KG', 'STKWT_KG', 'SPKWT_KG', 'FFWT_G', 'FNWT_G', 'KWT_G', 'WETMESO_G']
      : ['TRIAL_CODE', 'YEAR', 'PLOT_NO', 'PALM_NO', 'FRUIT_TYPE', 'BWT_KG', 'STKWT_KG', 'SPKWT_KG', 'FFWT_G', 'FNWT_G', 'KWT_G', 'WETMESO_G', 'FTB_PCT', 'MTF_PCT', 'KTF_PCT', 'KTB_PCT', 'LAB_OTB_PCT', 'MILL_OER_PCT'];

    const lines = [headers.join(',')];
    records.forEach(r => {
      const m = computeBunchMetrics(r);
      const row = scope === 'raw'
        ? [r.plot, r.palm, r.fruitType, r.bwt, r.stkwt, r.spkwt, r.ffwt, r.fnwt, r.kwt, r.wetmeso]
        : [trial.code, trial.bunchAnalysisData.year, r.plot, r.palm, r.fruitType, r.bwt, r.stkwt, r.spkwt, r.ffwt, r.fnwt, r.kwt, r.wetmeso, m.ftb, m.mtf, m.ktf, m.ktb, m.otb, m.oer];
      lines.push(row.join(','));
    });

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `DATABUNC_${trial.code}_${trial.bunchAnalysisData.year}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    closeModal(modals.exportCsv);
    showToast(`Exported ${records.length} bunch analysis records to CSV`);
  }

  // ================= Modal 7: Read Excel BackUp + Sample Excel Template =================

  function downloadSampleExcel() {
    if (typeof window.XLSX === 'undefined') {
      showToast('Excel library not loaded. Please check your connection.');
      return;
    }
    const trial = getCurrentTrial();
    const code = trial ? trial.code : 'DTP1';
    const sampleRows = [
      { PLOT_NO: 1, PALM_NO: 1, FRUIT_TYPE: 'Tenera', BWT_KG: 18.5, STKWT_KG: 2.1, SPKWT_KG: 12.6, FFWT_G: 280.0, FNWT_G: 42.0, KWT_G: 18.5, WETMESO_G: 218.0 },
      { PLOT_NO: 1, PALM_NO: 2, FRUIT_TYPE: 'Tenera', BWT_KG: 16.8, STKWT_KG: 1.8, SPKWT_KG: 11.4, FFWT_G: 265.0, FNWT_G: 40.5, KWT_G: 17.4, WETMESO_G: 205.0 },
      { PLOT_NO: 2, PALM_NO: 1, FRUIT_TYPE: 'Tenera', BWT_KG: 21.0, STKWT_KG: 2.4, SPKWT_KG: 14.4, FFWT_G: 310.0, FNWT_G: 46.0, KWT_G: 21.0, WETMESO_G: 242.0 },
      { PLOT_NO: 2, PALM_NO: 2, FRUIT_TYPE: 'Dura',   BWT_KG: 24.5, STKWT_KG: 2.9, SPKWT_KG: 16.0, FFWT_G: 340.0, FNWT_G: 128.0, KWT_G: 24.5, WETMESO_G: 192.0 }
    ];
    const ws = window.XLSX.utils.json_to_sheet(sampleRows);
    const wb = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(wb, ws, 'BunchAnalysis');
    window.XLSX.writeFile(wb, `Sample_Bunch_Analysis_${code}.xlsx`);
    showToast('Downloaded Sample Bunch Analysis Excel template (.xlsx)');
  }

  function processBackupExcelFile(file) {
    if (!file) return;
    if (typeof window.XLSX === 'undefined') {
      showToast('Excel parser not loaded.');
      return;
    }

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const data = new Uint8Array(evt.target.result);
        const wb = window.XLSX.read(data, { type: 'array' });
        const sheetName = wb.SheetNames[0];
        const jsonRows = window.XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { defval: '' });

        const parsed = jsonRows.map((row, i) => {
          const norm = {};
          Object.keys(row).forEach(k => { norm[k.trim().toUpperCase().replace(/\s+/g, '_')] = row[k]; });
          return {
            plot: Number(norm.PLOT_NO || norm.PLOT || (i + 1)) || 1,
            palm: Number(norm.PALM_NO || norm.PALM || 1) || 1,
            fruitType: String(norm.FRUIT_TYPE || norm.TYPE || 'Tenera').trim() || 'Tenera',
            bwt: parseFloat(norm.BWT_KG || norm.BWT || norm.BUNCH_WT || 18.5) || 0,
            stkwt: parseFloat(norm.STKWT_KG || norm.STKWT || norm.STALK_WT || 2.0) || 0,
            spkwt: parseFloat(norm.SPKWT_KG || norm.SPKWT || norm.SPIKELET_WT || 12.5) || 0,
            ffwt: parseFloat(norm.FFWT_G || norm.FFWT || norm.FRUIT_WT || 280.0) || 0,
            fnwt: parseFloat(norm.FNWT_G || norm.FNWT || norm.NUT_WT || 42.0) || 0,
            kwt: parseFloat(norm.KWT_G || norm.KWT || norm.KERNEL_WT || 18.5) || 0,
            wetmeso: parseFloat(norm.WETMESO_G || norm.WETMESO || norm.WET_MESO || 215.0) || 0
          };
        }).filter(r => r.bwt > 0);

        uploadedBackupRows = parsed;
        uploadedBackupFileName = file.name;

        const titleEl = document.getElementById('bunch-backup-drop-title');
        const statusEl = document.getElementById('bunch-backup-status-text');
        if (titleEl) titleEl.textContent = `Loaded: ${file.name} (${parsed.length} rows)`;
        if (statusEl) statusEl.textContent = `Ready to restore ${parsed.length} bunch records from ${file.name}`;
      } catch (err) {
        console.error(err);
        showToast('Error reading Excel file. Please use the Sample Excel template.');
      }
    };
    reader.readAsArrayBuffer(file);
  }

  function handleConfirmReadBackup() {
    const trial = getCurrentTrial();
    if (!trial) return;
    if (!uploadedBackupRows || uploadedBackupRows.length === 0) {
      showToast('Please upload a valid Excel (.xlsx / .xls / .csv) file first.');
      return;
    }
    trial.bunchAnalysisData.records = uploadedBackupRows;
    persistTrialBunchData(trial);
    uploadedBackupRows = null;
    closeModal(modals.readBackup);
    renderAll();
    showToast(`Restored ${trial.bunchAnalysisData.records.length} bunch records from ${uploadedBackupFileName}`);
  }

  // ================= Modal 8: Delete =================

  function openDeleteModal() {
    const trial = getCurrentTrial();
    if (!trial) return;
    document.getElementById('delete-bunch-trial-label').textContent = trial.code;
    document.getElementById('delete-bunch-year-label').textContent = trial.bunchAnalysisData.year;
    const inp = document.getElementById('delete-bunch-confirm-text');
    if (inp) inp.value = '';
    openModal(modals.deleteData);
  }

  function handleConfirmDelete() {
    const inp = document.getElementById('delete-bunch-confirm-text');
    if (!inp || inp.value.trim().toUpperCase() !== 'DELETE') {
      showToast('Please type DELETE to confirm.');
      return;
    }
    const trial = getCurrentTrial();
    if (!trial) return;
    trial.bunchAnalysisData.records = [];
    persistTrialBunchData(trial);
    closeModal(modals.deleteData);
    renderAll();
    showToast(`Cleared bunch analysis records for Trial ${trial.code}`);
  }

  // ================= Event Binding =================

  function bindEvents() {
    if (el.trialSelect) {
      el.trialSelect.addEventListener('change', (e) => {
        currentCode = e.target.value;
        localStorage.setItem('reada_active_trial', currentCode);
        activePlotFilter = 'all';
        renderAll();
        showToast(`Working Trial changed to ${currentCode}`);
      });
    }

    if (el.btnUpdateCodeList) {
      el.btnUpdateCodeList.addEventListener('click', () => {
        populateTrialDropdown();
        renderAll();
        showToast('Trial Code list refreshed');
      });
    }

    if (el.summaryFilterPlot) {
      el.summaryFilterPlot.addEventListener('change', (e) => {
        activePlotFilter = e.target.value;
        renderAll();
      });
    }

    if (el.summaryFilterFruit) {
      el.summaryFilterFruit.addEventListener('change', (e) => {
        activeFruitFilter = e.target.value;
        renderAll();
      });
    }

    // Procedure buttons
    document.getElementById('btn-new-bunch-entry')?.addEventListener('click', () => openFindModal('new'));
    document.getElementById('btn-edit-bunch-data')?.addEventListener('click', () => openFindModal('edit'));
    document.getElementById('btn-quick-edit-bunch')?.addEventListener('click', openBunchEditor);
    document.getElementById('btn-bunch-settings')?.addEventListener('click', openSettingsModal);
    document.getElementById('btn-calc-bunch-oer')?.addEventListener('click', openCalcModal);
    document.getElementById('btn-print-bunch-report')?.addEventListener('click', openPrintModal);
    document.getElementById('btn-save-bunch-csv')?.addEventListener('click', () => openModal(modals.exportCsv));
    document.getElementById('btn-read-bunch-backup')?.addEventListener('click', () => {
      uploadedBackupRows = null;
      const titleEl = document.getElementById('bunch-backup-drop-title');
      const statusEl = document.getElementById('bunch-backup-status-text');
      const fileInp = document.getElementById('bunch-backup-file-upload');
      if (titleEl) titleEl.textContent = 'Click to Browse or Drag & Drop Excel File Here';
      if (statusEl) statusEl.textContent = 'Waiting for Excel file upload';
      if (fileInp) fileInp.value = '';
      openModal(modals.readBackup);
    });
    document.getElementById('btn-delete-bunch-data')?.addEventListener('click', openDeleteModal);

    // Modal confirm buttons
    document.getElementById('btn-confirm-bunch-find')?.addEventListener('click', handleConfirmFind);
    document.getElementById('btn-editor-add-row')?.addEventListener('click', handleAddEditorRow);
    document.getElementById('btn-editor-recalc')?.addEventListener('click', () => {
      renderEditorTable();
      showToast('Recalculated FTB%, MTF%, and Mill OER%');
    });
    document.getElementById('btn-save-bunch-editor')?.addEventListener('click', handleSaveEditor);
    document.getElementById('btn-save-bunch-settings')?.addEventListener('click', handleSaveSettings);
    document.getElementById('btn-trigger-print')?.addEventListener('click', () => window.print());
    document.getElementById('btn-confirm-export-bunch')?.addEventListener('click', handleConfirmExportCsv);
    document.getElementById('btn-download-bunch-backup-sample')?.addEventListener('click', downloadSampleExcel);
    document.getElementById('btn-confirm-read-bunch-backup')?.addEventListener('click', handleConfirmReadBackup);
    document.getElementById('btn-confirm-delete-bunch')?.addEventListener('click', handleConfirmDelete);

    // Drag & Drop Excel upload
    const fileInput = document.getElementById('bunch-backup-file-upload');
    if (fileInput) {
      fileInput.addEventListener('change', (e) => {
        if (e.target.files && e.target.files[0]) processBackupExcelFile(e.target.files[0]);
      });
    }
    const dropZone = document.getElementById('bunch-backup-drop-zone');
    if (dropZone) {
      dropZone.addEventListener('dragover', (e) => { e.preventDefault(); dropZone.classList.add('dragover'); });
      dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));
      dropZone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropZone.classList.remove('dragover');
        if (e.dataTransfer?.files?.length) processBackupExcelFile(e.dataTransfer.files[0]);
      });
    }

    // Universal Modal close handlers
    document.querySelectorAll('.modal-overlay').forEach(overlay => {
      overlay.addEventListener('click', (e) => { if (e.target === overlay) closeModal(overlay); });
      overlay.querySelectorAll('.modal-close-icon, .btn-modal-cancel').forEach(btn => {
        btn.addEventListener('click', () => closeModal(overlay));
      });
    });

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const openM = document.querySelector('.modal-overlay.open');
        if (openM) closeModal(openM);
      }
    });
  }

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
    populateTrialDropdown();
    renderAll();
    bindEvents();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
