(() => {
  const POLL_INTERVAL_MS = 2500;
  const POLL_TIMEOUT_MS = 90000;

  let plans = [];
  let selectedPlanId = null;
  let pollTimer = null;
  let pollStartedAt = 0;

  const envBadge = document.getElementById('envBadge');
  const demoNotice = document.getElementById('demoNotice');
  const plansList = document.getElementById('plansList');
  const summaryPlanName = document.getElementById('summaryPlanName');
  const summaryAmount = document.getElementById('summaryAmount');
  const paymentForm = document.getElementById('paymentForm');
  const accountRefInput = document.getElementById('accountRef');
  const phoneInput = document.getElementById('phone');
  const phoneHint = document.getElementById('phoneHint');
  const formError = document.getElementById('formError');
  const payBtn = document.getElementById('payBtn');
  const btnText = payBtn.querySelector('.btn-text');
  const spinner = payBtn.querySelector('.spinner');

  const statusPanel = document.getElementById('statusPanel');
  const statusIcon = document.getElementById('statusIcon');
  const statusTitle = document.getElementById('statusTitle');
  const statusMessage = document.getElementById('statusMessage');
  const receiptDetails = document.getElementById('receiptDetails');
  const printReceiptBtn = document.getElementById('printReceiptBtn');
  const resetBtn = document.getElementById('resetBtn');
  const shortcodeMeta = document.getElementById('shortcodeMeta');

  function formatKes(amount) {
    return `KES ${Number(amount || 0).toLocaleString('en-KE')}`;
  }

  function normalizePhonePreview(raw) {
    const digits = String(raw || '').replace(/\D/g, '');
    if (/^0(7|1)\d{8}$/.test(digits)) return `254${digits.slice(1)}`;
    if (/^254(7|1)\d{8}$/.test(digits)) return digits;
    if (/^(7|1)\d{8}$/.test(digits)) return `254${digits}`;
    return null;
  }

  function setError(message) {
    if (!message) {
      formError.classList.add('hidden');
      formError.textContent = '';
      return;
    }
    formError.textContent = message;
    formError.classList.remove('hidden');
  }

  function setSubmitting(submitting) {
    payBtn.disabled = submitting || !selectedPlanId;
    spinner.classList.toggle('hidden', !submitting);
    const plan = plans.find((p) => p.id === selectedPlanId);
    btnText.textContent = submitting
      ? 'Sending STK Push…'
      : plan
        ? `Pay ${formatKes(plan.price)} with M-Pesa`
        : 'Pay with M-Pesa';
  }

  function selectPlan(planId) {
    selectedPlanId = planId;
    const plan = plans.find((p) => p.id === planId);
    if (!plan) return;

    document.querySelectorAll('.plan-card').forEach((card) => {
      const isSelected = card.dataset.planId === planId;
      card.classList.toggle('selected', isSelected);
      card.setAttribute('aria-checked', String(isSelected));
    });

    summaryPlanName.textContent = `${plan.name} (/${plan.period})`;
    summaryAmount.textContent = formatKes(plan.price);
    setSubmitting(false);
    setError('');
  }

  function renderPlans() {
    plansList.innerHTML = '';
    for (const plan of plans) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'plan-card';
      btn.dataset.planId = plan.id;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', 'false');

      const top = document.createElement('div');
      top.className = 'plan-top';

      const nameWrap = document.createElement('div');
      nameWrap.className = 'plan-name-wrap';

      const name = document.createElement('span');
      name.className = 'plan-name';
      name.textContent = plan.name;
      nameWrap.appendChild(name);

      if (plan.badge) {
        const badge = document.createElement('span');
        badge.className = 'plan-badge';
        badge.textContent = plan.badge;
        nameWrap.appendChild(badge);
      }

      const price = document.createElement('div');
      price.className = 'plan-price';
      const priceVal = document.createElement('strong');
      priceVal.textContent = formatKes(plan.price);
      const pricePeriod = document.createElement('span');
      pricePeriod.textContent = `per ${plan.period}`;
      price.append(priceVal, pricePeriod);

      top.append(nameWrap, price);

      const desc = document.createElement('p');
      desc.className = 'plan-desc';
      desc.textContent = plan.description;

      const list = document.createElement('ul');
      list.className = 'plan-features';
      for (const feat of plan.features) {
        const li = document.createElement('li');
        li.textContent = feat;
        list.appendChild(li);
      }

      btn.append(top, desc, list);
      btn.addEventListener('click', () => selectPlan(plan.id));
      plansList.appendChild(btn);
    }

    const defaultPlan = plans.find((p) => p.id === 'family') || plans[0];
    if (defaultPlan) selectPlan(defaultPlan.id);
  }

  function showStatus(tx, override = null) {
    paymentForm.classList.add('hidden');
    statusPanel.classList.remove('hidden');

    statusIcon.className = 'status-icon';
    receiptDetails.innerHTML = '';
    printReceiptBtn.classList.add('hidden');

    const state = override?.state || tx.status;

    if (state === 'pending') {
      statusIcon.classList.add('status-pending');
      statusIcon.textContent = '';
      statusTitle.textContent = 'Check your phone';
      statusMessage.textContent =
        override?.message ||
        tx.customerMessage ||
        'Enter your M-Pesa PIN to complete the Cedarmond TV payment.';
      renderReceiptRows([
        ['Plan', tx.planName],
        ['Amount', formatKes(tx.amount)],
        ['Phone', `+${tx.phone}`],
        ['Reference', tx.accountRef],
        ['Mode', tx.mode === 'demo' ? 'Demo Simulation' : 'Daraja STK Push'],
      ]);
      return;
    }

    if (state === 'paid') {
      statusIcon.classList.add('status-paid');
      statusIcon.textContent = '✓';
      statusTitle.textContent = 'Payment Confirmed!';
      statusMessage.textContent = `${tx.planName} is now active on Cedarmond TV.`;
      renderReceiptRows([
        ['M-Pesa Receipt', tx.receiptNumber || 'Confirmed via STK'],
        ['Plan Activated', tx.planName],
        ['Amount Paid', formatKes(tx.amount)],
        ['Phone Number', `+${tx.phone}`],
        ['Account Ref', tx.accountRef],
        ['Status', tx.mode === 'demo' ? 'Paid (Demo)' : 'Paid'],
      ]);
      printReceiptBtn.classList.remove('hidden');
      return;
    }

    statusIcon.classList.add(state === 'cancelled' ? 'status-cancelled' : 'status-failed');
    statusIcon.textContent = '✕';
    statusTitle.textContent = state === 'cancelled' ? 'Payment Cancelled' : 'Payment Failed';
    statusMessage.textContent =
      override?.message ||
      tx.resultDesc ||
      'The M-Pesa payment was not completed. You can try again.';
    renderReceiptRows([
      ['Plan', tx.planName],
      ['Amount', formatKes(tx.amount)],
      ['Phone', `+${tx.phone}`],
    ]);
  }

  function renderReceiptRows(rows) {
    receiptDetails.innerHTML = '';
    for (const [label, value] of rows) {
      const dt = document.createElement('dt');
      dt.textContent = label;
      const dd = document.createElement('dd');
      dd.textContent = value;
      receiptDetails.append(dt, dd);
    }
    receiptDetails.classList.remove('hidden');
  }

  function stopPolling() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  function startPolling(initialTx) {
    stopPolling();
    pollStartedAt = Date.now();
    showStatus(initialTx);

    pollTimer = setInterval(async () => {
      if (Date.now() - pollStartedAt > POLL_TIMEOUT_MS) {
        stopPolling();
        showStatus(initialTx, {
          state: 'failed',
          message: 'Timed out waiting for M-Pesa confirmation. If you paid, check your SMS receipt before retrying.',
        });
        return;
      }

      try {
        const res = await fetch(`/api/mpesa/status/${encodeURIComponent(initialTx.checkoutRequestId)}`);
        const data = await res.json();
        if (!res.ok) return;

        if (data.status !== 'pending') {
          stopPolling();
          showStatus(data);
        }
      } catch {
        // Keep polling on transient network blips
      }
    }, POLL_INTERVAL_MS);
  }

  function resetCheckout() {
    stopPolling();
    statusPanel.classList.add('hidden');
    paymentForm.classList.remove('hidden');
    setError('');
    setSubmitting(false);
  }

  phoneInput.addEventListener('input', () => {
    const normalized = normalizePhonePreview(phoneInput.value);
    if (!phoneInput.value.trim()) {
      phoneHint.textContent = 'Enter a Safaricom number (07XX or 01XX).';
    } else if (normalized) {
      phoneHint.textContent = `Will send STK Push to ${normalized}`;
    } else {
      phoneHint.textContent = 'Format: 0712 345 678, 0110 123 456, or 254712345678';
    }
  });

  paymentForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    setError('');

    if (!selectedPlanId) {
      return setError('Please select a Cedarmond TV plan.');
    }

    const normalizedPhone = normalizePhonePreview(phoneInput.value);
    if (!normalizedPhone) {
      phoneInput.focus();
      return setError('Enter a valid Kenyan Safaricom phone number (e.g. 0712 345 678).');
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/mpesa/stkpush', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          planId: selectedPlanId,
          phone: normalizedPhone,
          accountRef: accountRefInput.value.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSubmitting(false);
        return setError(data.error || 'Failed to start M-Pesa payment.');
      }

      startPolling(data);
    } catch {
      setSubmitting(false);
      setError('Could not reach the payment server. Check that it is running and try again.');
    }
  });

  printReceiptBtn.addEventListener('click', () => window.print());
  resetBtn.addEventListener('click', resetCheckout);

  async function init() {
    try {
      const res = await fetch('/api/config');
      const config = await res.json();
      plans = config.plans || [];

      if (config.mode === 'demo') {
        envBadge.textContent = 'Demo Mode';
        envBadge.className = 'env-badge env-demo';
        demoNotice.classList.remove('hidden');
      } else if (config.env === 'production') {
        envBadge.textContent = 'M-Pesa Live';
        envBadge.className = 'env-badge env-live';
      } else {
        envBadge.textContent = 'Daraja Sandbox';
        envBadge.className = 'env-badge env-sandbox';
      }

      if (config.shortcode) {
        const label = config.transactionType === 'CustomerBuyGoodsOnline' ? 'Till' : 'Paybill';
        shortcodeMeta.textContent = `${label}: ${config.shortcode}`;
      }

      renderPlans();
    } catch {
      envBadge.textContent = 'Offline';
      envBadge.className = 'env-badge';
      plansList.innerHTML = '<div class="alert alert-error">Failed to load plans from server.</div>';
    }
  }

  init();
})();
