/* ============================================
   SIMULADO BB — CESGRANRIO
   app.js — Lógica completa da aplicação (VERSÃO ESTÁVEL)
   ============================================ */

/* ---- SUPABASE ---- */
const SUPABASE_URL  = 'https://jjrfqbcxjecodnvxcyvi.supabase.co'
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImpqcmZxYmN4amVjb2RudnhjeXZpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzczMjU3NDMsImV4cCI6MjA5MjkwMTc0M30.G6PMeS5hnsc6Sk6DOuiL4-zH4bxE_jM5Wcnxctho79Q'

// Inicializa o cliente Supabase
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY)

/* ---- GUARD DE AUTENTICAÇÃO ---- */
async function checkSession() {
  const { data: { session } } = await sb.auth.getSession();
  
  if (!session && !window.location.hash.includes('access_token')) {
    if (!window.location.pathname.includes('login.html')) {
      window.location.href = 'login.html';
    }
  }
}
checkSession();

/* ---- ESTADO GLOBAL ---- */
const state = {
  config: { qty: 5, subject: 'Aleatório', timePerQ: 120 },
  questions: [],
  current: 0,
  answers: {},
  revealed: {},
  timerInterval: null,
  totalTimerInterval: null,
  timeLeft: 0,
  maxTime: 0,
  paused: false,
  totalTime: 0,
  reviewMode: false,
}

/* ---- TEXTOS DE LOADING ---- */
const loadingMessages = [
  'Gerando questões no estilo Cesgranrio...',
  'Calibrando dificuldade para Escriturário BB...',
  'Elaborando gabaritos e explicações...',
  'Isso pode levar até 40 segundos, aguarde...',
]
let loadingMsgInterval = null

/* ---- INICIALIZAÇÃO ---- */
document.addEventListener('DOMContentLoaded', () => {
  setupChips('qty-opts',  'qty',       parseInt)
  setupChips('subj-opts', 'subject',   String)
  setupChips('time-opts', 'timePerQ',  parseInt)
  
  const startBtn = document.getElementById('btn-start');
  if(startBtn) startBtn.addEventListener('click', startSimulado);
  
  loadHistory()
})

/* ---- CHIPS DE CONFIGURAÇÃO ---- */
function setupChips(groupId, key, parse) {
  const group = document.getElementById(groupId)
  if (!group) return
  group.querySelectorAll('.chip').forEach(btn => {
    btn.addEventListener('click', () => {
      group.querySelectorAll('.chip').forEach(b => b.classList.remove('active'))
      btn.classList.add('active')
      state.config[key] = parse(btn.dataset.val)
    })
  })
}

function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'))
  const target = document.getElementById(id);
  if(target) target.classList.add('active');
}

/* ---- INICIAR SIMULADO (CORRIGIDO) ---- */
async function startSimulado() {
  clearAllTimers()
  state.questions = []
  state.answers   = {}
  state.revealed  = {}
  state.current   = 0
  state.totalTime = 0
  state.paused    = false
  state.reviewMode = false

  showScreen('screen-loading')
  animateLoadingMessages()

  const { qty, subject } = state.config
  const subjectPrompt = subject === 'Aleatório'
    ? `Distribua as ${qty} questões entre estas disciplinas: Língua Portuguesa, Matemática Financeira, Conhecimentos Bancários, Raciocínio Lógico e Atualidades do Mercado Financeiro.`
    : `Todas as ${qty} questões devem ser da disciplina: ${subject}.`

  const prompt = `Gere exatamente ${qty} questões de múltipla escolha no estilo Cesgranrio para o Banco do Brasil. 
  ${subjectPrompt}
  Responda APENAS o JSON puro:
  {
    "questions": [
      {
        "id": 1,
        "subject": "nome",
        "text": "enunciado",
        "options": [
          {"letter": "A", "text": "texto"},
          {"letter": "B", "text": "texto"},
          {"letter": "C", "text": "texto"},
          {"letter": "D", "text": "texto"},
          {"letter": "E", "text": "texto"}
        ],
        "correct": "letra",
        "explanation": "explicação"
      }
    ]
  }`

  const url = `${SUPABASE_URL}/functions/v1/swift-task`

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${SUPABASE_ANON_KEY}` // CORREÇÃO: Cabeçalho de autorização adicionado
      },
      body: JSON.stringify({ prompt })
    })

    if (!response.ok) {
        const errorDetail = await response.text();
        throw new Error(`Erro ${response.status}: ${errorDetail}`);
    }

    const raw = await response.text();
    // Limpeza de Markdown para evitar erros de parse
    const clean = raw.replace(/```json|```/g, '').trim();
    const data = JSON.parse(clean);

    if (!data.questions || !Array.isArray(data.questions)) throw new Error('Formato de dados inválido');

    state.questions = data.questions;
    clearInterval(loadingMsgInterval);
    startQuiz();

  } catch (err) {
    clearInterval(loadingMsgInterval);
    console.error('Erro na requisição:', err);
    document.getElementById('screen-loading').innerHTML = `
      <div style="text-align:center; padding: 2rem;">
        <p style="color:#ff5a5a; margin-bottom:1rem;">⚠️ Erro ao gerar questões.</p>
        <p style="font-size:12px; color:#ccc; margin-bottom:2rem;">${err.message}</p>
        <button class="btn-ghost" onclick="location.reload()">Tentar Novamente</button>
      </div>
    `;
  }
}

/* ---- LOGICA DO QUIZ ---- */
function startQuiz() {
  showScreen('screen-quiz')
  
  // Reinicia cronômetro total
  clearInterval(state.totalTimerInterval)
  state.totalTimerInterval = setInterval(() => {
    if (!state.paused) state.totalTime++
  }, 1000)

  renderQuestion()
  startQuestionTimer()
}

function renderQuestion() {
  const { questions, current, answers, revealed } = state
  const q = questions[current]
  if (!q) return

  document.getElementById('q-counter').textContent = `Questão ${current + 1} de ${questions.length}`
  document.getElementById('prog-fill').style.width = `${(Object.keys(revealed).length / questions.length) * 100}%`
  document.getElementById('q-num').textContent = String(current + 1).padStart(2, '0')
  document.getElementById('q-subject-tag').textContent = q.subject
  document.getElementById('q-text').textContent = q.text

  renderOptions(q, current)
  renderExplanation(q, current)
  renderDots()
  updateNavButtons()
}

function renderOptions(q, idx) {
  const container = document.getElementById('q-options')
  container.innerHTML = ''
  const userAnswer = state.answers[idx]
  const isRevealed = state.revealed[idx]

  q.options.forEach(opt => {
    const div = document.createElement('div')
    div.className = 'option'

    if (isRevealed) {
      if (opt.letter === q.correct) div.classList.add('revealed-correct')
      else if (opt.letter === userAnswer) div.classList.add('wrong')
    } else if (opt.letter === userAnswer) {
      div.classList.add('selected')
    }

    div.innerHTML = `<span class="opt-letter">${opt.letter}</span><span class="opt-text">${opt.text}</span>`
    if (!isRevealed) div.addEventListener('click', () => selectAnswer(opt.letter))
    container.appendChild(div)
  })
}

function selectAnswer(letter) {
  if (state.revealed[state.current]) return
  state.answers[state.current] = letter
  state.revealed[state.current] = true
  clearInterval(state.timerInterval)
  renderQuestion()
}

function renderExplanation(q, idx) {
  const box = document.getElementById('q-explanation')
  if (state.revealed[idx]) {
    const isCorrect = state.answers[idx] === q.correct
    box.style.display = 'block'
    box.innerHTML = `<strong>Gabarito: ${q.correct}</strong>${isCorrect ? ' ✓' : ' ✗'} — ${q.explanation}`
  } else {
    box.style.display = 'none'
  }
}

function renderDots() {
  const container = document.getElementById('nav-dots')
  if(!container) return;
  container.innerHTML = ''
  state.questions.forEach((q, i) => {
    const dot = document.createElement('button')
    dot.className = `dot ${i === state.current ? 'current' : ''}`
    if (state.revealed[i]) dot.classList.add(state.answers[i] === q.correct ? 'correct' : 'wrong')
    dot.addEventListener('click', () => {
      state.current = i
      renderQuestion()
      if (!state.revealed[i]) startQuestionTimer()
      else clearInterval(state.timerInterval)
    })
    container.appendChild(dot)
  })
}

function goQ(dir) {
  if (dir === 1 && state.current === state.questions.length - 1) {
    confirmFinish()
    return
  }
  state.current = Math.max(0, Math.min(state.questions.length - 1, state.current + dir))
  renderQuestion()
  if (!state.revealed[state.current]) startQuestionTimer()
  else clearInterval(state.timerInterval)
}

function updateNavButtons() {
  const btnPrev = document.getElementById('btn-prev')
  const btnNext = document.getElementById('btn-next')
  if(!btnPrev || !btnNext) return;
  
  btnPrev.style.opacity = state.current === 0 ? '0.3' : '1'
  btnPrev.style.pointerEvents = state.current === 0 ? 'none' : 'auto'
  btnNext.textContent = state.current === state.questions.length - 1 ? 'Finalizar ✓' : 'Próxima →'
}

/* ---- TIMERS ---- */
function startQuestionTimer() {
  clearInterval(state.timerInterval)
  const row = document.getElementById('timer-row')
  const fill = document.getElementById('timer-bar-fill')
  const disp = document.getElementById('timer-display')

  if (state.config.timePerQ === 0 || state.reviewMode) { 
    if(row) row.style.display = 'none'; 
    return 
  }

  if(row) row.style.display = 'flex'
  state.timeLeft = state.config.timePerQ
  state.maxTime = state.config.timePerQ
  state.paused = false
  updatePauseBtn()
  updateTimerDisplay()

  state.timerInterval = setInterval(() => {
    if (state.paused) return
    state.timeLeft--
    updateTimerDisplay()

    const pct = (state.timeLeft / state.maxTime) * 100
    if(fill) fill.style.width = `${pct}%`

    if (pct <= 20) {
      if(disp) disp.classList.add('danger')
      if(fill) fill.classList.add('danger')
    }

    if (state.timeLeft <= 0) {
      clearInterval(state.timerInterval)
      if (!state.revealed[state.current]) {
        state.revealed[state.current] = true
        renderQuestion()
      }
    }
  }, 1000)
}

function updateTimerDisplay() {
  const m = Math.floor(state.timeLeft / 60)
  const s = state.timeLeft % 60
  const el = document.getElementById('timer-display');
  if(el) el.textContent = `${m}:${String(s).padStart(2, '0')}`
}

function togglePause() { 
  state.paused = !state.paused; 
  updatePauseBtn(); 
}

function updatePauseBtn() { 
  const btn = document.getElementById('btn-pause');
  if(btn) btn.textContent = state.paused ? '▶ Continuar' : '⏸ Pausar'; 
}

function clearAllTimers() {
  clearInterval(state.timerInterval)
  clearInterval(state.totalTimerInterval)
  clearInterval(loadingMsgInterval)
}

function animateLoadingMessages() {
  let i = 0
  const el = document.getElementById('loading-text')
  if (el) el.textContent = loadingMessages[0]
  loadingMsgInterval = setInterval(() => {
    i = (i + 1) % loadingMessages.length
    if (el) el.textContent = loadingMessages[i]
  }, 3000)
}

/* ---- RESULTADOS E HISTÓRICO ---- */
function confirmFinish() {
  const answered = Object.keys(state.answers).length
  if (answered < state.questions.length) {
    if (!confirm(`Há ${state.questions.length - answered} questão(ões) em branco. Deseja finalizar mesmo assim?`)) return
  }
  clearAllTimers()
  showResults()
}

function showResults() {
  showScreen('screen-result')
  const total = state.questions.length
  const correct = state.questions.filter((q, i) => state.answers[i] === q.correct).length
  const wrong = state.questions.filter((q, i) => state.revealed[i] && state.answers[i] !== q.correct).length
  const blank = total - Object.keys(state.revealed).length
  const pct = total > 0 ? Math.round((correct / total) * 100) : 0

  document.getElementById('res-score').textContent = `${pct}%`
  document.getElementById('res-correct').textContent = correct
  document.getElementById('res-wrong').textContent = wrong
  document.getElementById('res-blank').textContent = blank

  const mins = Math.floor(state.totalTime / 60)
  const secs = state.totalTime % 60
  document.getElementById('res-time').textContent = `${mins}:${String(secs).padStart(2,'0')}`

  renderBreakdown()
  saveToHistory(pct, correct, total)
}

function renderBreakdown() {
  const subjects = {}
  state.questions.forEach((q, i) => {
    if (!subjects[q.subject]) subjects[q.subject] = { correct: 0, total: 0 }
    subjects[q.subject].total++
    if (state.answers[i] === q.correct) subjects[q.subject].correct++
  })

  const container = document.getElementById('subject-breakdown');
  if(!container) return;
  container.innerHTML = Object.entries(subjects).map(([name, data]) => {
    const pct = Math.round((data.correct / data.total) * 100)
    return `
      <div class="sb-row">
        <span class="sb-name">${name}</span>
        <div class="sb-bar-wrap"><div class="sb-bar" style="width:${pct}%"></div></div>
        <span class="sb-pct">${pct}%</span>
      </div>
    `
  }).join('')
}

function saveToHistory(pct, correct, total) {
  const history = getHistory()
  history.unshift({
    date: new Date().toLocaleString('pt-BR'),
    subject: state.config.subject,
    pct, correct, total
  })
  localStorage.setItem('simulado-bb-history', JSON.stringify(history.slice(0, 10)))
  loadHistory()
}

function getHistory() {
  try {
    return JSON.parse(localStorage.getItem('simulado-bb-history') || '[]')
  } catch { return [] }
}

function loadHistory() {
  const history = getHistory()
  const section = document.getElementById('history-section')
  const list = document.getElementById('history-list')
  if (!section || !list) return
  if (history.length === 0) { section.style.display = 'none'; return }

  section.style.display = 'block'
  list.innerHTML = history.map(h => `
    <div class="history-item">
      <div>
        <div class="hi-info">${h.subject} · ${h.correct}/${h.total}</div>
        <div class="hi-date">${h.date}</div>
      </div>
      <div class="hi-score">${h.pct}%</div>
    </div>
  `).join('')
}

function reviewMode() {
  state.reviewMode = true
  state.current = 0
  showScreen('screen-quiz')
  renderQuestion()
}

sb.auth.onAuthStateChange((event, session) => {
  if (event === 'SIGNED_IN' && session) showScreen('screen-home');
});