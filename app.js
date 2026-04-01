
const firebaseConfig = {
  apiKey: "AIzaSyCEq8AFWDsJTlJgyGxDP0lKHlpwk-kgjqM",
  authDomain: "gestaopendencias-5a5cc.firebaseapp.com",
  projectId: "gestaopendencias-5a5cc",
  storageBucket: "gestaopendencias-5a5cc.firebasestorage.app",
  messagingSenderId: "657893063824",
  appId: "1:657893063824:web:9c5d960c3cd51011ab6c15",
  measurementId: "G-NT88J740E4"
};

firebase.initializeApp(firebaseConfig);
const auth = firebase.auth();
const db = firebase.firestore();

const state = {
  authUser:null, profile:null,
  setores:[], areas:[], maquinas:[], materiais:[], users:[], pendencias:[], tasks:[],
  currentView:"dashboard", pendenciaFilter:{},
  selectedMaterials:[]
};

const el = id => document.getElementById(id);
const toNum = (v,d=0) => Number.isFinite(Number(v)) ? Number(v) : d;
const todayYmd = () => new Date().toISOString().slice(0,10);
const safe = v => String(v ?? "").replace(/[<>&"]/g,m=>({"<":"&lt;",">":"&gt;","&":"&amp;",'"':"&quot;"}[m]));
const slug = v => String(v||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g,"_").replace(/^_+|_+$/g,"");

function diag(msg){
  const now = new Date().toLocaleTimeString();
  if(el("authDiag")) el("authDiag").textContent = `[${now}] ${msg}`;
  console.log(msg);
}
function authErrorText(err){
  const code = err?.code || "";
  const map = {
    "auth/user-not-found":"Usuário não encontrado no Authentication.",
    "auth/wrong-password":"Senha incorreta.",
    "auth/invalid-email":"Email inválido.",
    "auth/operation-not-allowed":"Login Email/Senha não está ativado no Firebase Authentication.",
    "auth/too-many-requests":"Muitas tentativas. Tente mais tarde.",
    "auth/network-request-failed":"Falha de rede.",
    "permission-denied":"Permissão negada pelo Firestore rules."
  };
  return map[code] || (err?.message || String(err));
}

function isGestorGlobal(){ return (state.profile?.role||"")==="gestor_global"; }
function isGestorSetor(){ return (state.profile?.role||"")==="gestor_setor"; }
function isGestor(){ return isGestorGlobal() || isGestorSetor(); }
function isManutentor(){ return (state.profile?.role||"")==="manutentor"; }
function scopeSetorId(){ return state.profile?.setorPrincipalId || state.profile?.setorId || ""; }
function scopeAreaId(){ return state.profile?.areaPadrinhoId || ""; }

function setAuthTab(tab){
  document.querySelectorAll("[data-auth-tab]").forEach(b=>b.classList.toggle("active", b.dataset.authTab===tab));
  el("paneLogin").classList.toggle("active", tab==="login");
  el("paneRegister").classList.toggle("active", tab==="register");
}
document.querySelectorAll("[data-auth-tab]").forEach(b=>b.addEventListener("click", ()=>setAuthTab(b.dataset.authTab)));

function setScreen(authVisible){
  el("authScreen").classList.toggle("active", authVisible);
  el("appScreen").classList.toggle("active", !authVisible);
}
function setRoleVisibility(){
  document.querySelectorAll(".role-gestor").forEach(n=>n.classList.toggle("hidden", !isGestor()));
}
function setView(view){
  state.currentView = view;
  document.querySelectorAll(".nav-btn").forEach(b=>b.classList.toggle("active", b.dataset.view===view));
  document.querySelectorAll(".view").forEach(v=>v.classList.toggle("active", v.id===`view-${view}`));
  el("viewTitle").textContent = ({
    dashboard:"Dashboard", pendencias:"Pendências", programacao:"Programação",
    estrutura:"Estrutura", usuarios:"Usuários", materiais:"Materiais", teste:"Teste"
  })[view] || "Prometeon";
}
function setMsg(id,msg){ if(el(id)) el(id).textContent = msg; }

async function login(){
  try{
    setMsg("authMsg","Entrando...");
    diag("Tentando autenticar no Firebase Authentication...");
    await auth.signInWithEmailAndPassword(el("loginEmail").value.trim(), el("loginSenha").value);
    diag("Autenticação concluída.");
  }catch(err){
    setMsg("authMsg", authErrorText(err));
    diag(`Falha no login: ${err.code || "sem-codigo"} | ${err.message || err}`);
  }
}
async function registerUser(){
  try{
    const nome = el("regNome").value.trim();
    const email = el("regEmail").value.trim();
    const senha = el("regSenha").value;
    const especialidade = el("regEspecialidade").value.trim();
    if(!nome || !email || !senha){ setMsg("authMsg","Nome, email e senha são obrigatórios."); return; }
    setMsg("authMsg","Criando acesso...");
    diag("Criando usuário no Authentication...");
    const cred = await auth.createUserWithEmailAndPassword(email, senha);
    diag(`Usuário criado no Auth com UID ${cred.user.uid}. Gravando perfil no Firestore...`);
    await db.collection("users").doc(cred.user.uid).set({
      nome, email, role:"manutentor", setorId:"", setorPrincipalId:"", areaPadrinhoId:"",
      especialidade, createdAt: firebase.firestore.FieldValue.serverTimestamp()
    }, {merge:true});
    setMsg("authMsg","Acesso criado.");
    diag("Perfil inicial criado em users/{uid}.");
  }catch(err){
    setMsg("authMsg", authErrorText(err));
    diag(`Falha ao criar acesso: ${err.code || "sem-codigo"} | ${err.message || err}`);
  }
}
async function logout(){ await auth.signOut(); }

function matchesScope(doc){
  if(isGestorGlobal()) return true;
  const setor = doc.setorId || doc.setorPrincipalId || "";
  if(scopeSetorId() && setor && setor !== scopeSetorId()) return false;
  return true;
}

function normalizeTipo(p){
  const tipo = String(p.tipo||"").toLowerCase();
  if(tipo==="seguranca") return "seguranca";
  if(String(p.status||"").toLowerCase()==="nao_concluida") return "nao_concluida";
  if(tipo==="producao") return "producao";
  if(tipo==="qualidade") return "qualidade";
  return "melhoria";
}
function normalizePendencia(id,p){
  return {
    id,
    setorId:p.setorId||"", setorNome:p.setorNome||p.setor||"",
    areaId:p.areaId||"", areaNome:p.areaNome||p.area||"",
    maquinaId:p.maquinaId||p.machineId||"", maquinaNome:p.maquinaNome||p.machine||"",
    atividade:p.atividade||p.title||"",
    tipo:normalizeTipo(p),
    criticidade:(p.criticidade||p.criticality||"baixa").replace("média","media"),
    tempoPreparacao:toNum(p.tempoPreparacao||p.horasPreparacao,0),
    tempoExecucao:toNum(p.tempoExecucao||p.horasExecucao,1),
    quantidadeManutentores:toNum(p.quantidadeManutentores||p.qtdManutentores,1),
    esforco:(p.esforco||p.effort||"leve").replace("médio","medio"),
    descricao:p.descricao||p.note||"",
    materiais:Array.isArray(p.materiais) ? p.materiais : String(p.materiais||"").split(",").map(v=>v.trim()).filter(Boolean),
    status:p.status||"aberta",
    materialStatus:p.materialStatus||"nao_definido",
    createdBy:p.createdBy||"",
    testSeed:!!p.testSeed
  };
}
function normalizeProfile(uid, data){
  return {
    id: uid,
    nome: data?.nome || data?.name || auth.currentUser?.email || "Usuário",
    email: data?.email || auth.currentUser?.email || "",
    role: data?.role || "manutentor",
    setorId: data?.setorId || "",
    setorPrincipalId: data?.setorPrincipalId || data?.setorId || "",
    areaPadrinhoId: data?.areaPadrinhoId || "",
    especialidade: data?.especialidade || "",
    active: data?.active !== false
  };
}
async function loadProfile(uid){
  diag(`Lendo perfil em users/${uid} ...`);
  const ref = db.collection("users").doc(uid);
  const snap = await ref.get();
  if(!snap.exists){
    diag("Perfil não existe. Criando perfil padrão...");
    const profile = normalizeProfile(uid, {});
    await ref.set({
      nome: profile.nome, email: profile.email, role: profile.role,
      setorId: profile.setorId, setorPrincipalId: profile.setorPrincipalId,
      areaPadrinhoId: profile.areaPadrinhoId, especialidade: profile.especialidade,
      createdAt: firebase.firestore.FieldValue.serverTimestamp()
    }, {merge:true});
    state.profile = profile;
  }else{
    const raw = snap.data();
    state.profile = normalizeProfile(uid, raw);
    const patch = {};
    if(raw.nome === undefined && raw.name !== undefined) patch.nome = raw.name;
    if(raw.setorId === undefined) patch.setorId = state.profile.setorId;
    if(raw.setorPrincipalId === undefined) patch.setorPrincipalId = state.profile.setorPrincipalId;
    if(raw.areaPadrinhoId === undefined) patch.areaPadrinhoId = state.profile.areaPadrinhoId;
    if(raw.especialidade === undefined) patch.especialidade = state.profile.especialidade;
    if(raw.email === undefined) patch.email = state.profile.email;
    if(Object.keys(patch).length){
      diag("Perfil encontrado, mas incompleto. Corrigindo campos padrão automaticamente...");
      await ref.set(patch, {merge:true});
    }
  }
  el("sessionInfo").textContent = `${state.profile.nome||""} • ${state.profile.role||""}`;
  diag(`Perfil carregado com sucesso. Role: ${state.profile.role}`);
}

async function loadCollections(){
  diag("Carregando coleções principais...");
  const names = ["setores","areas","maquinas","materiais","users","pendencias","tasks"];
  const snaps = await Promise.all(names.map(n=>db.collection(n).get()));
  state.setores = snaps[0].docs.map(d=>({id:d.id,...d.data()})).filter(matchesScope);
  state.areas = snaps[1].docs.map(d=>({id:d.id,...d.data()})).filter(matchesScope);
  state.maquinas = snaps[2].docs.map(d=>({id:d.id,...d.data()})).filter(matchesScope);
  state.materiais = snaps[3].docs.map(d=>({id:d.id,...d.data()})).filter(matchesScope);
  state.users = snaps[4].docs.map(d=>({id:d.id,...d.data()})).filter(matchesScope);
  state.pendencias = snaps[5].docs.map(d=>normalizePendencia(d.id,d.data())).filter(matchesScope);
  state.tasks = snaps[6].docs.map(d=>({id:d.id,...d.data()})).filter(matchesScope);
  fillBaseSelectors();
  fillTechnicalFilter();
  renderMaterialsDatalist();
  renderAll();
  diag("Coleções carregadas.");
}

function fillSelect(node, items, placeholder="Selecione", valueKey="id", textKey="nome"){
  if(!node) return;
  const current = node.value;
  node.innerHTML = `<option value="">${placeholder}</option>` + items.map(i=>`<option value="${safe(i[valueKey])}">${safe(i[textKey])}</option>`).join("");
  if(items.some(i=>String(i[valueKey])===String(current))) node.value = current;
}
function fillBaseSelectors(){
  const setores = isGestorGlobal() ? state.setores : state.setores.filter(s=>!scopeSetorId() || s.id===scopeSetorId());
  fillSelect(el("pSetor"), setores);
  fillSelect(el("areaSetor"), setores);
  fillSelect(el("maqSetor"), setores);
  if(!isGestorGlobal() && scopeSetorId()){
    ["pSetor","areaSetor","maqSetor"].forEach(id=>{ if(el(id)) el(id).value = scopeSetorId(); });
  }
  fillAreaSelectors(); fillMachineSelectors();
}
function fillAreaSelectors(){
  const setorPend = el("pSetor")?.value || scopeSetorId();
  fillSelect(el("pArea"), state.areas.filter(a=>!setorPend || a.setorId===setorPend));
  const setorMaq = el("maqSetor")?.value || scopeSetorId();
  fillSelect(el("maqArea"), state.areas.filter(a=>!setorMaq || a.setorId===setorMaq));
  if(isManutentor() && scopeAreaId() && el("pArea")) el("pArea").value = scopeAreaId();
}
function fillMachineSelectors(){
  const setorId = el("pSetor")?.value || scopeSetorId();
  const areaId = el("pArea")?.value || scopeAreaId();
  fillSelect(el("pMaquina"), state.maquinas.filter(m=>(!setorId || m.setorId===setorId) && (!areaId || m.areaId===areaId)));
}
function fillTechnicalFilter(){
  const opts = [...new Set(state.users.filter(u=>u.role==="manutentor").map(u=>u.especialidade||"").filter(Boolean))].sort();
  el("technicalFilter").innerHTML = `<option value="">todos</option>` + opts.map(v=>`<option value="${safe(v)}">${safe(v)}</option>`).join("");
}

// smart material
function renderMaterialsDatalist(){
  const dl = el("materiaisDatalist");
  dl.innerHTML = state.materiais.slice(0,500).map(m=>`<option value="${safe(`${m.codigo || ""} - ${m.descricao || ""}`)}"></option>`).join("");
}
function searchMaterials(term){
  const q = String(term||"").trim().toLowerCase();
  if(!q) return [];
  return state.materiais.map(m=>({
    ...m,
    score:(String(m.codigo||"").toLowerCase().includes(q)?5:0)+(String(m.descricao||"").toLowerCase().includes(q)?3:0)+(String(m.descricao||"").toLowerCase().startsWith(q)?2:0)
  })).filter(m=>m.score>0).sort((a,b)=>b.score-a.score || String(a.descricao||"").localeCompare(String(b.descricao||""),"pt-BR")).slice(0,8);
}
function addSelectedMaterial(id){
  const mat = state.materiais.find(m=>m.id===id);
  if(!mat) return;
  const key = `${mat.codigo || ""}|${mat.descricao || ""}`;
  if(state.selectedMaterials.some(m=>`${m.codigo || ""}|${m.descricao || ""}`===key)) return;
  state.selectedMaterials.push({codigo:mat.codigo||"", descricao:mat.descricao||"", quantidade:1});
  renderSelectedMaterials();
}
function removeSelectedMaterial(idx){ state.selectedMaterials.splice(idx,1); renderSelectedMaterials(); }
window.removeSelectedMaterial = removeSelectedMaterial;
window.adjustMaterialQty = function(idx,delta){
  const current = state.selectedMaterials[idx]; if(!current) return;
  current.quantidade = Math.max(1, toNum(current.quantidade,1)+delta); renderSelectedMaterials();
}
window.addSmartMaterial = function(id){ addSelectedMaterial(id); };
function renderSelectedMaterials(){
  el("selectedMaterials").innerHTML = state.selectedMaterials.map((m,idx)=>`
    <div class="chip">
      <div>${safe(m.codigo || "-")} • ${safe(m.descricao || "-")} • qtd ${safe(String(m.quantidade || 1))}</div>
      <div class="row">
        <button class="small secondary" onclick="window.adjustMaterialQty(${idx},-1)">-</button>
        <button class="small secondary" onclick="window.adjustMaterialQty(${idx},1)">+</button>
        <button class="small danger" onclick="removeSelectedMaterial(${idx})">x</button>
      </div>
    </div>
  `).join("") || `<div class="muted">Nenhum material selecionado.</div>`;
}
function renderMaterialSuggestions(term){
  const results = searchMaterials(term);
  el("smartMaterialSuggestions").innerHTML = results.map(m=>`
    <div class="item">
      <strong>${safe(m.codigo || "-")}</strong>
      <div class="muted">${safe(m.descricao || "-")}</div>
      <div class="row mt"><button class="small" onclick="window.addSmartMaterial('${safe(m.id)}')">Adicionar</button></div>
    </div>
  `).join("") || `<div class="muted">Sem sugestões.</div>`;
}

// motor 30.4
function prioridadeBase(p){
  if(p.tipo==="seguranca") return 50000;
  if(p.tipo==="nao_concluida" || String(p.status).toLowerCase()==="nao_concluida") return 40000;
  if(p.tipo==="producao") return 30000;
  if(p.tipo==="qualidade") return 20000;
  return 10000;
}
function criticidadeBonus(v){ if(v==="alta") return 3000; if(v==="media") return 2000; return 1000; }
function materialBonus(v){ return String(v).toLowerCase()==="material_separado" ? 100 : 0; }
function prioridadeScore(p){ return prioridadeBase(p) + criticidadeBonus(p.criticidade) + materialBonus(p.materialStatus); }
function pendenciaHoras(p){ return toNum(p.tempoPreparacao) + toNum(p.tempoExecucao); }
function pendenciaText(p){ return [p.atividade,p.descricao,p.maquinaNome,p.areaNome,p.setorNome].join(" ").toLowerCase(); }
function buildTeam(setorId){
  return state.users.filter(u=>u.role==="manutentor").filter(u=>u.setorPrincipalId===setorId).map(u=>({
    id:u.id, nome:u.nome, setorId:u.setorPrincipalId, areaPadrinhoId:u.areaPadrinhoId||"",
    especialidade:(u.especialidade||"").toLowerCase(),
    totalHoras:0, horasManha:0, horasTarde:0, pesadoHoje:0, cargaScore:0
  })).sort((a,b)=>a.nome.localeCompare(b.nome,"pt-BR"));
}
function canFitMaintainer(m, horas, esforco){
  if(m.totalHoras + horas > 7) return false;
  if(esforco==="pesado" && m.pesadoHoje >= 1) return false;
  const manhaLivre = Math.max(0, 4 - m.horasManha);
  const tardeLivre = Math.max(0, 3 - m.horasTarde);
  return (manhaLivre + tardeLivre) >= horas;
}
function allocateHours(m, horas){
  let remaining = horas, slot = "";
  const manhaLivre = Math.max(0, 4 - m.horasManha);
  const tardeLivre = Math.max(0, 3 - m.horasTarde);
  if(manhaLivre >= remaining){ m.horasManha += remaining; slot = "manha"; remaining = 0; }
  else if(tardeLivre >= remaining){ m.horasTarde += remaining; slot = "tarde"; remaining = 0; }
  else{
    const useM = Math.min(manhaLivre, remaining); m.horasManha += useM; remaining -= useM;
    const useT = Math.min(tardeLivre, remaining); m.horasTarde += useT; remaining -= useT;
    slot = "dia_completo";
  }
  m.totalHoras = m.horasManha + m.horasTarde;
  return slot;
}
function candidateScore(m,p,text){
  let score = 0;
  if(m.areaPadrinhoId && p.areaId && m.areaPadrinhoId===p.areaId) score += 10000;
  if(m.especialidade && text.includes(m.especialidade)) score += 1500;
  score -= m.totalHoras * 200;
  score -= m.cargaScore * 5;
  score -= m.pesadoHoje * 1000;
  score += Math.max(0, 4 - m.horasManha) * 15;
  score += Math.max(0, 3 - m.horasTarde) * 15;
  return score;
}
function chooseCandidateForPendencia(p, team, excludedIds=[], technicalFilter=""){
  const horas = pendenciaHoras(p);
  const text = pendenciaText(p);
  let candidates = team.filter(m=>!excludedIds.includes(m.id)).filter(m=>canFitMaintainer(m, horas, p.esforco));
  if(technicalFilter){
    const tf = technicalFilter.toLowerCase();
    const filtered = candidates.filter(m=>String(m.especialidade||"").toLowerCase()===tf);
    if(filtered.length) candidates = filtered;
  }
  if(!candidates.length) return null;
  candidates.sort((a,b)=>{
    const diff = candidateScore(b,p,text) - candidateScore(a,p,text);
    if(diff!==0) return diff;
    return a.nome.localeCompare(b.nome,"pt-BR");
  });
  return candidates[0];
}
function registerAssignment(m,p,horas){
  m.cargaScore += horas * (p.esforco==="pesado" ? 4 : p.esforco==="medio" ? 2 : 1);
  if(p.esforco==="pesado") m.pesadoHoje += 1;
}
function distributeForDate(dateYmd, technicalFilter=""){
  const results = [];
  const pendencias = state.pendencias.filter(p=>["aberta","nao_concluida","aguardando_material","programada","pausada"].includes(String(p.status).toLowerCase())).slice().sort((a,b)=>{
    const diff = prioridadeScore(b)-prioridadeScore(a);
    if(diff!==0) return diff;
    return a.atividade.localeCompare(b.atividade,"pt-BR");
  });
  const bySetor = {};
  pendencias.forEach(p=>{ if(!bySetor[p.setorId]) bySetor[p.setorId]=[]; bySetor[p.setorId].push(p); });
  Object.keys(bySetor).forEach(setorId=>{
    const team = buildTeam(setorId);
    const setorPendencias = bySetor[setorId];
    for(const p of setorPendencias){
      const horas = pendenciaHoras(p); if(horas<=0) continue;
      const m1 = chooseCandidateForPendencia(p, team, [], technicalFilter); if(!m1) continue;
      const slot1 = allocateHours(m1, horas); registerAssignment(m1,p,horas);
      results.push({manutentorId:m1.id, manutentorNome:m1.nome, pendenciaId:p.id, data:dateYmd, slot:slot1, totalHoras:horas, esforco:p.esforco, status:"programado", setorId:p.setorId, areaId:p.areaId, sourcePriority:prioridadeScore(p)});
      if(toNum(p.quantidadeManutentores,1)===2){
        const m2 = chooseCandidateForPendencia(p, team, [m1.id], technicalFilter);
        if(m2){
          const slot2 = allocateHours(m2, horas); registerAssignment(m2,p,horas);
          results.push({manutentorId:m2.id, manutentorNome:m2.nome, pendenciaId:p.id, data:dateYmd, slot:slot2, totalHoras:horas, esforco:p.esforco, status:"programado", setorId:p.setorId, areaId:p.areaId, sourcePriority:prioridadeScore(p)});
        }
      }
    }
  });
  return results;
}
function forecastWeekMaterials(startYmd, technicalFilter=""){
  const out = {};
  const base = new Date(startYmd + "T00:00:00");
  for(let i=0;i<5;i++){
    const d = new Date(base); d.setDate(base.getDate()+i);
    const dateYmd = d.toISOString().slice(0,10);
    const tasks = distributeForDate(dateYmd, technicalFilter);
    const pendMap = Object.fromEntries(state.pendencias.map(p=>[p.id,p]));
    tasks.forEach(t=>{
      const p = pendMap[t.pendenciaId];
      (p?.materiais || []).forEach(m=>{
        const key = typeof m === "string" ? m : `${m.codigo || ""} ${m.descricao || ""}`.trim();
        if(!key) return;
        out[key] = (out[key] || 0) + (typeof m === "object" ? toNum(m.quantidade,1) : 1);
      });
    });
  }
  return out;
}

// renders
function renderDashboard(){
  const pend = state.pendencias.filter(matchesScope);
  const tasksHoje = state.tasks.filter(t=>t.data===todayYmd() && matchesScope(t));
  el("kpiPendencias").textContent = String(pend.length);
  el("kpiSeguranca").textContent = String(pend.filter(p=>p.tipo==="seguranca").length);
  el("kpiNaoConcluidas").textContent = String(pend.filter(p=>String(p.status).toLowerCase()==="nao_concluida").length);
  el("kpiHoje").textContent = String(tasksHoje.length);
  el("dashboardResumo").innerHTML = `<div class="item">Setores: ${safe(String(state.setores.length))}</div><div class="item">Áreas: ${safe(String(state.areas.length))}</div><div class="item">Máquinas: ${safe(String(state.maquinas.length))}</div><div class="item">Materiais: ${safe(String(state.materiais.length))}</div>`;
  const people = isGestor() ? state.users.filter(u=>u.role==="manutentor").slice(0,8) : state.users.filter(u=>u.id===state.profile.id);
  el("dashboardEquipe").innerHTML = people.map(u=>{
    const tasks = state.tasks.filter(t=>t.manutentorId===u.id && t.data===todayYmd());
    const horas = tasks.reduce((s,t)=>s+toNum(t.totalHoras),0);
    const pct = Math.min(100, (horas/7)*100);
    return `<div class="item"><strong>${safe(u.nome||"-")}</strong><div class="muted">${safe(u.especialidade||"-")} • ${tasks.length} task(s) • ${horas.toFixed(1)}h</div><div class="progress"><span style="width:${pct}%"></span></div></div>`;
  }).join("") || `<div class="item">Sem dados.</div>`;
}
function renderPendencias(){
  const f = state.pendenciaFilter || {};
  let rows = state.pendencias.filter(matchesScope);
  if(f.status) rows = rows.filter(p=>p.status===f.status);
  if(f.tipo) rows = rows.filter(p=>p.tipo===f.tipo);
  if(f.criticidade) rows = rows.filter(p=>p.criticidade===f.criticidade);
  rows.sort((a,b)=>prioridadeScore(b)-prioridadeScore(a));
  el("listaPendencias").innerHTML = rows.map(p=>`
    <div class="item">
      <strong>${safe(p.atividade)}</strong>
      <div class="muted">${safe(p.setorNome||p.setorId)} • ${safe(p.areaNome||p.areaId)} • ${safe(p.maquinaNome||p.maquinaId)}</div>
      <div class="row">
        <span class="badge ${p.tipo==='seguranca' ? 'badge-danger' : ''}">${safe(p.tipo)}</span>
        <span class="badge ${p.criticidade==='alta' ? 'badge-warn' : ''}">${safe(p.criticidade)}</span>
        <span class="badge">${safe(p.status)}</span>
        <span class="badge">${safe(p.materialStatus)}</span>
        <span class="badge">${safe(p.esforco)}</span>
      </div>
      <div class="muted">Prep: ${safe(String(p.tempoPreparacao))}h • Exec: ${safe(String(p.tempoExecucao))}h • Pessoas: ${safe(String(p.quantidadeManutentores))}</div>
      <div class="muted">${safe(p.descricao)}</div>
      <div class="muted">Materiais: ${safe((p.materiais||[]).map(m=>typeof m==='string'?m:`${m.codigo||''} ${m.descricao||''} x${m.quantidade||1}`).join(", ") || "-")}</div>
      <div class="row mt">
        <button class="small secondary" onclick="updatePendenciaStatus('${p.id}','em_atendimento')">Em atendimento</button>
        <button class="small secondary" onclick="updatePendenciaStatus('${p.id}','nao_concluida')">Não concluída</button>
        <button class="small secondary" onclick="updatePendenciaStatus('${p.id}','concluida')">Concluir</button>
        <button class="small secondary" onclick="updatePendenciaStatus('${p.id}','pausada')">Pausar</button>
      </div>
    </div>
  `).join("") || `<div class="item">Nenhuma pendência.</div>`;
}
function renderTasks(){
  const date = el("programDate").value || todayYmd();
  const tf = el("technicalFilter").value || "";
  let rows = isGestor() ? state.tasks.filter(t=>t.data===date && matchesScope(t)) : state.tasks.filter(t=>t.data===date && t.manutentorId===state.profile.id);
  if(tf){
    const allowedIds = new Set(state.users.filter(u=>String(u.especialidade||"").toLowerCase()===tf.toLowerCase()).map(u=>u.id));
    rows = rows.filter(t=>allowedIds.has(t.manutentorId));
  }
  const pendMap = Object.fromEntries(state.pendencias.map(p=>[p.id,p]));
  const grouped = {};
  rows.forEach(t=>{ const k=t.manutentorNome||t.manutentorId; if(!grouped[k]) grouped[k]=[]; grouped[k].push(t); });
  el("programResumo").innerHTML = Object.entries(grouped).map(([nome,items])=>{
    const horas = items.reduce((s,i)=>s+toNum(i.totalHoras),0);
    return `<div class="item"><strong>${safe(nome)}</strong><div class="muted">${items.length} task(s) • ${horas.toFixed(1)}h</div></div>`;
  }).join("") || `<div class="item">Sem tasks na data.</div>`;
  const forecast = forecastWeekMaterials(el("programDate").value || todayYmd(), tf);
  el("weekMaterialsResumo").innerHTML = Object.entries(forecast).sort((a,b)=>b[1]-a[1]).map(([m,q])=>`<div class="item">${safe(m)}<div class="muted">Uso previsto: ${safe(String(q))}</div></div>`).join("") || `<div class="item">Sem previsão.</div>`;
  el("listaTasks").innerHTML = rows.map(t=>{
    const p = pendMap[t.pendenciaId] || {};
    return `<div class="item"><strong>${safe(t.manutentorNome||"-")}</strong><div class="muted">${safe(p.atividade||t.pendenciaId)}</div><div class="muted">${safe(t.slot||"-")} • ${safe(String(t.totalHoras||0))}h • ${safe(t.esforco||"-")}</div><div class="muted">${safe(p.setorNome||p.setorId||"-")} • ${safe(p.areaNome||p.areaId||"-")} • ${safe(p.maquinaNome||p.maquinaId||"-")}</div><div class="row mt"><button class="small secondary" onclick="updateTaskStatus('${t.id}','em_atendimento')">Em atendimento</button><button class="small secondary" onclick="updateTaskStatus('${t.id}','concluida')">Concluir</button><button class="small secondary" onclick="updateTaskStatus('${t.id}','pausada')">Pausar</button></div></div>`;
  }).join("") || `<div class="item">Sem tasks.</div>`;
}
function renderEstrutura(){
  fillBaseSelectors();
  el("listaSetores").innerHTML = state.setores.map(s=>`<div class="item">${safe(s.nome||s.id)}</div>`).join("") || `<div class="item">Sem setores.</div>`;
  el("listaAreas").innerHTML = state.areas.map(a=>`<div class="item">${safe(a.nome||a.id)}<div class="muted">${safe(a.setorId||"-")}</div></div>`).join("") || `<div class="item">Sem áreas.</div>`;
  el("listaMaquinas").innerHTML = state.maquinas.map(m=>`<div class="item">${safe(m.nome||m.id)}<div class="muted">${safe(m.setorId||"-")} • ${safe(m.areaId||"-")}</div></div>`).join("") || `<div class="item">Sem máquinas.</div>`;
}
function renderUsers(){
  el("listaUsuarios").innerHTML = state.users.map(u=>`
    <div class="item">
      <strong>${safe(u.nome||u.name||"-")}</strong>
      <div class="muted">${safe(u.email||"-")}</div>
      <div class="muted">${safe(u.role||"-")} • Setor: ${safe(u.setorPrincipalId||u.setorId||"-")} • Área padrinho: ${safe(u.areaPadrinhoId||"-")} • Esp.: ${safe(u.especialidade||"-")}</div>
      ${isGestor() ? `<div class="row mt"><select id="role_${safe(u.id)}"><option value="manutentor" ${u.role==="manutentor" ? "selected" : ""}>manutentor</option><option value="gestor_setor" ${u.role==="gestor_setor" ? "selected" : ""}>gestor_setor</option>${isGestorGlobal() ? `<option value="gestor_global" ${u.role==="gestor_global" ? "selected" : ""}>gestor_global</option>` : ""}</select><select id="setor_${safe(u.id)}"><option value="">Sem setor</option>${state.setores.map(s=>`<option value="${safe(s.id)}" ${u.setorPrincipalId===s.id ? "selected" : ""}>${safe(s.nome)}</option>`).join("")}</select><select id="area_${safe(u.id)}"><option value="">Sem área padrinho</option>${state.areas.filter(a=>!u.setorPrincipalId || a.setorId===u.setorPrincipalId).map(a=>`<option value="${safe(a.id)}" ${u.areaPadrinhoId===a.id ? "selected" : ""}>${safe(a.nome)}</option>`).join("")}</select><button class="small" onclick="saveUserScope('${u.id}')">Salvar usuário</button></div>` : ""}
    </div>
  `).join("") || `<div class="item">Sem usuários.</div>`;
}
function renderMateriais(){
  const q = String(el("materialsSearch")?.value || "").toLowerCase().trim();
  let rows = state.materiais.slice();
  if(q){ rows = rows.filter(m=>String(m.codigo||"").toLowerCase().includes(q) || String(m.descricao||"").toLowerCase().includes(q)); }
  el("listaMateriais").innerHTML = rows.map(m=>`<div class="item"><strong>${safe(m.codigo||"-")}</strong><div class="muted">${safe(m.descricao||"-")}</div></div>`).join("") || `<div class="item">Sem materiais.</div>`;
}
function renderAll(){
  setRoleVisibility(); renderDashboard(); renderPendencias(); renderTasks(); renderEstrutura(); renderUsers(); renderMateriais(); renderSelectedMaterials();
}

// CRUD and ops
function pendenciaPayload(){
  const setorId = el("pSetor").value || scopeSetorId();
  const areaId = el("pArea").value || scopeAreaId();
  const maquinaId = el("pMaquina").value;
  const setor = state.setores.find(s=>s.id===setorId);
  const area = state.areas.find(a=>a.id===areaId);
  const maq = state.maquinas.find(m=>m.id===maquinaId);
  return {
    setorId, setorNome:setor?.nome||"", areaId, areaNome:area?.nome||"", maquinaId, maquinaNome:maq?.nome||"",
    atividade:el("pAtividade").value.trim(), tipo:el("pTipo").value, criticidade:el("pCriticidade").value,
    tempoPreparacao:toNum(el("pTempoPreparacao").value,0), tempoExecucao:toNum(el("pTempoExecucao").value,1),
    quantidadeManutentores:toNum(el("pQuantidadeManutentores").value,1), esforco:el("pEsforco").value,
    descricao:el("pDescricao").value.trim(),
    materiais: state.selectedMaterials.map(m=>({codigo:m.codigo, descricao:m.descricao, quantidade:m.quantidade})),
    status:el("pStatus").value, materialStatus:el("pMaterialStatus").value, createdBy:state.profile.id,
    createdAt:firebase.firestore.FieldValue.serverTimestamp()
  };
}
async function savePendencia(){
  try{
    const payload = pendenciaPayload();
    if(!payload.setorId || !payload.areaId || !payload.maquinaId || !payload.atividade){ setMsg("pendenciaMsg","Setor, área, máquina e atividade são obrigatórios."); return; }
    await db.collection("pendencias").add(payload);
    state.selectedMaterials = []; renderSelectedMaterials(); el("materialQuickSearch").value = "";
    setMsg("pendenciaMsg","Pendência salva."); await loadCollections();
  }catch(err){ setMsg("pendenciaMsg", err.message || String(err)); }
}
async function updatePendenciaStatus(id,status){
  try{
    await db.collection("pendencias").doc(id).update({status});
    await loadCollections();
  }catch(err){ alert(err.message || String(err)); }
}
window.updatePendenciaStatus = updatePendenciaStatus;

async function updateTaskStatus(id,status){
  try{
    const ref = db.collection("tasks").doc(id);
    const snap = await ref.get();
    if(!snap.exists) return;
    const task = {id:snap.id, ...snap.data()};
    await ref.update({status});
    if(status === "concluida" && task.pendenciaId){
      await db.collection("pendencias").doc(task.pendenciaId).set({status:"concluida"}, {merge:true});
    }
    if((status === "pausada" || status === "nao_concluida") && task.pendenciaId){
      await db.collection("pendencias").doc(task.pendenciaId).set({status:"nao_concluida"}, {merge:true});
    }
    await loadCollections();
  }catch(err){ alert(err.message || String(err)); }
}
window.updateTaskStatus = updateTaskStatus;

async function gerarDia(){
  try{
    const date = el("programDate").value || todayYmd();
    const tf = el("technicalFilter").value || "";
    setMsg("programMsg","Gerando dia...");
    const tasks = distributeForDate(date, tf);
    const batch = db.batch();
    const existing = await db.collection("tasks").where("data","==",date).get();
    existing.docs.forEach(doc=>{ if(matchesScope(doc.data())) batch.delete(doc.ref); });
    tasks.forEach(t=>batch.set(db.collection("tasks").doc(), t));
    tasks.forEach(t=>{ if(t.pendenciaId) batch.set(db.collection("pendencias").doc(t.pendenciaId), {status:"programada"}, {merge:true}); });
    await batch.commit();
    setMsg("programMsg", `Dia gerado com ${tasks.length} task(s).`);
    await loadCollections();
  }catch(err){ setMsg("programMsg", err.message || String(err)); }
}
async function gerarSemana(){
  try{
    const tf = el("technicalFilter").value || "";
    setMsg("programMsg","Gerando semana...");
    const start = new Date((el("programDate").value || todayYmd()) + "T00:00:00");
    for(let i=0;i<5;i++){
      const d = new Date(start); d.setDate(start.getDate()+i);
      const ymd = d.toISOString().slice(0,10);
      const tasks = distributeForDate(ymd, tf);
      const batch = db.batch();
      const existing = await db.collection("tasks").where("data","==",ymd).get();
      existing.docs.forEach(doc=>{ if(matchesScope(doc.data())) batch.delete(doc.ref); });
      tasks.forEach(t=>batch.set(db.collection("tasks").doc(), t));
      await batch.commit();
    }
    setMsg("programMsg","Semana gerada.");
    await loadCollections();
  }catch(err){ setMsg("programMsg", err.message || String(err)); }
}
async function reprocessarNaoConcluidas(){
  try{
    setMsg("programMsg","Reprocessando pendências não concluídas...");
    const snap = await db.collection("pendencias").where("status","==","nao_concluida").get();
    if(snap.empty){ setMsg("programMsg","Nenhuma pendência não concluída para reprocessar."); return; }
    const batch = db.batch();
    snap.docs.forEach(doc=>batch.set(doc.ref, {status:"aberta"}, {merge:true}));
    await batch.commit();
    setMsg("programMsg","Pendências não concluídas recolocadas como abertas para nova programação.");
    await loadCollections();
  }catch(err){ setMsg("programMsg", err.message || String(err)); }
}
async function saveUserScope(uid){
  try{
    const role = el(`role_${uid}`).value;
    const setorPrincipalId = el(`setor_${uid}`).value || "";
    const areaPadrinhoId = el(`area_${uid}`).value || "";
    await db.collection("users").doc(uid).set({role, setorPrincipalId, setorId:setorPrincipalId, areaPadrinhoId}, {merge:true});
    await loadCollections();
  }catch(err){ alert(err.message || String(err)); }
}
window.saveUserScope = saveUserScope;
async function saveSetor(){ const nome = el("setorNome").value.trim(); if(!nome) return; const id = slug(nome); await db.collection("setores").doc(id).set({nome,setorId:id,createdAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true}); el("setorNome").value = ""; await loadCollections(); }
async function saveArea(){ const setorId = el("areaSetor").value || scopeSetorId(); const nome = el("areaNome").value.trim(); if(!setorId || !nome) return; const id = slug(`${setorId}_${nome}`); await db.collection("areas").doc(id).set({nome,setorId,createdAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true}); el("areaNome").value = ""; await loadCollections(); }
async function saveMaquina(){ const setorId = el("maqSetor").value || scopeSetorId(); const areaId = el("maqArea").value; const nome = el("maqNome").value.trim(); if(!setorId || !areaId || !nome) return; const id = slug(`${areaId}_${nome}`); await db.collection("maquinas").doc(id).set({nome,setorId,areaId,createdAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true}); el("maqNome").value = ""; await loadCollections(); }
async function saveMaterial(){ const codigo = el("matCodigo").value.trim(); const descricao = el("matDescricao").value.trim(); if(!codigo || !descricao) return; await db.collection("materiais").doc(slug(codigo)).set({codigo,descricao,setorId:scopeSetorId()||"",createdAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true}); el("matCodigo").value = ""; el("matDescricao").value = ""; await loadCollections(); }
async function importCsv(){
  const file = el("matCsv").files[0]; if(!file) return;
  const text = await file.text(); const lines = text.split(/\r?\n/).map(v=>v.trim()).filter(Boolean);
  const batch = db.batch();
  lines.forEach((line,idx)=>{ if(idx===0 && line.toLowerCase().includes("codigo")) return; const [codigo,...rest] = line.split(","); const descricao = rest.join(",").trim(); if(!codigo || !descricao) return;
    batch.set(db.collection("materiais").doc(slug(codigo.trim())), {codigo:codigo.trim(), descricao, setorId:scopeSetorId()||"", createdAt:firebase.firestore.FieldValue.serverTimestamp()}, {merge:true});
  });
  await batch.commit(); await loadCollections();
}
async function carregarTeste(){
  try{
    setMsg("testeMsg","Carregando teste...");
    const batch = db.batch();
    const setorId = scopeSetorId() || "upgr"; const setorNome = "UPGR";
    batch.set(db.collection("setores").doc(setorId), {nome:setorNome,setorId,testSeed:true}, {merge:true});
    ["cortadeiras","frisos","confeccao"].forEach(a=>batch.set(db.collection("areas").doc(a), {nome:a.toUpperCase(),setorId,testSeed:true}, {merge:true}));
    [["ctb1","CTB1","cortadeiras"],["ctb2","CTB2","cortadeiras"],["tst1","TST1","frisos"],["lcg1","LCG1","confeccao"]].forEach(([id,nome,areaId])=>batch.set(db.collection("maquinas").doc(id), {nome,setorId,areaId,testSeed:true}, {merge:true}));
    [["PARM8","Parafuso M8"],["ROL6204","Rolamento 6204"],["ARRM8","Arruela M8"],["PORM8","Porca M8"]].forEach(([codigo,descricao])=>batch.set(db.collection("materiais").doc(slug(codigo)), {codigo,descricao,setorId,testSeed:true}, {merge:true}));
    const pends = [
      {atividade:"Troca de proteção de segurança", tipo:"seguranca", criticidade:"alta", areaId:"cortadeiras", maquinaId:"ctb1", maquinaNome:"CTB1", esforco:"medio"},
      {atividade:"Ajuste de sensor produção", tipo:"producao", criticidade:"alta", areaId:"cortadeiras", maquinaId:"ctb2", maquinaNome:"CTB2", esforco:"leve"},
      {atividade:"Revisão de qualidade guia", tipo:"qualidade", criticidade:"media", areaId:"frisos", maquinaId:"tst1", maquinaNome:"TST1", esforco:"leve"},
      {atividade:"Substituição de conjunto pesado", tipo:"melhoria", criticidade:"alta", areaId:"confeccao", maquinaId:"lcg1", maquinaNome:"LCG1", esforco:"pesado"},
      {atividade:"Pendência parada dia anterior", tipo:"melhoria", criticidade:"alta", areaId:"cortadeiras", maquinaId:"ctb1", maquinaNome:"CTB1", esforco:"leve", status:"nao_concluida"}
    ];
    pends.forEach((p,idx)=>batch.set(db.collection("pendencias").doc(`teste_pend_${idx+1}`), {
      setorId,setorNome, areaId:p.areaId, areaNome:p.areaId.toUpperCase(), maquinaId:p.maquinaId, maquinaNome:p.maquinaNome,
      atividade:p.atividade, tipo:p.tipo, criticidade:p.criticidade, tempoPreparacao:0.5, tempoExecucao:2, quantidadeManutentores: idx===3 ? 2 : 1, esforco:p.esforco,
      descricao:"Dado de teste", materiais:[{codigo:"PARM8",descricao:"Parafuso M8",quantidade:4},{codigo:"ROL6204",descricao:"Rolamento 6204",quantidade:1}],
      status:p.status || "aberta", materialStatus:"material_separado", createdBy:"testSeed", testSeed:true
    }, {merge:true})));
    await batch.commit();
    setMsg("testeMsg","Teste carregado.");
    await loadCollections();
  }catch(err){ setMsg("testeMsg", err.message || String(err)); }
}
async function removerTeste(){
  try{
    setMsg("testeMsg","Removendo teste...");
    for(const col of ["pendencias","maquinas","areas","setores","tasks","materiais"]){
      const snap = await db.collection(col).where("testSeed","==",true).get();
      if(snap.empty) continue;
      const batch = db.batch(); snap.docs.forEach(doc=>batch.delete(doc.ref)); await batch.commit();
    }
    setMsg("testeMsg","Teste removido.");
    await loadCollections();
  }catch(err){ setMsg("testeMsg", err.message || String(err)); }
}

function bindEvents(){
  el("btnLogin").addEventListener("click", login);
  el("btnRegister").addEventListener("click", registerUser);
  el("btnLogout").addEventListener("click", logout);
  el("btnRefresh").addEventListener("click", loadCollections);
  document.querySelectorAll(".nav-btn").forEach(b=>b.addEventListener("click", ()=>setView(b.dataset.view)));
  ["pSetor","areaSetor","maqSetor"].forEach(id=>el(id)?.addEventListener("change", ()=>{ fillAreaSelectors(); fillMachineSelectors(); }));
  el("pArea").addEventListener("change", fillMachineSelectors);
  el("btnSalvarPendencia").addEventListener("click", savePendencia);
  el("btnAplicarFiltros").addEventListener("click", ()=>{ state.pendenciaFilter = {status:el("fStatus").value, tipo:el("fTipo").value, criticidade:el("fCriticidade").value}; renderPendencias(); });
  el("btnLimparFiltros").addEventListener("click", ()=>{ state.pendenciaFilter = {}; ["fStatus","fTipo","fCriticidade"].forEach(id=>el(id).value=""); renderPendencias(); });
  el("programDate").value = todayYmd();
  el("btnGerarDia").addEventListener("click", gerarDia);
  el("btnGerarSemana").addEventListener("click", gerarSemana);
  el("btnReprocessarNaoConcluidas").addEventListener("click", reprocessarNaoConcluidas);
  el("btnVerMeuDia").addEventListener("click", renderTasks);
  el("technicalFilter").addEventListener("change", renderTasks);
  el("btnSalvarSetor").addEventListener("click", saveSetor);
  el("btnSalvarArea").addEventListener("click", saveArea);
  el("btnSalvarMaquina").addEventListener("click", saveMaquina);
  el("btnSalvarMaterial").addEventListener("click", saveMaterial);
  el("btnImportarCsv").addEventListener("click", importCsv);
  el("materialsSearch").addEventListener("input", renderMateriais);
  el("materialQuickSearch").addEventListener("input", e=>renderMaterialSuggestions(e.target.value));
  el("btnCarregarTeste").addEventListener("click", carregarTeste);
  el("btnRemoverTeste").addEventListener("click", removerTeste);
  document.querySelectorAll("[data-kpi]").forEach(card=>card.addEventListener("click", ()=>{ setView("pendencias"); const k = card.dataset.kpi; if(k==="seguranca") state.pendenciaFilter = {tipo:"seguranca"}; else if(k==="nao_concluida") state.pendenciaFilter = {status:"nao_concluida"}; else state.pendenciaFilter = {}; renderPendencias(); }));
}

auth.onAuthStateChanged(async user=>{
  state.authUser = user;
  if(!user){
    diag("Sem sessão ativa.");
    state.profile = null;
    setScreen(true);
    return;
  }
  try{
    diag(`Sessão detectada. UID ${user.uid}`);
    await loadProfile(user.uid);
    await loadCollections();
    setScreen(false);
    setView("dashboard");
  }catch(err){
    setMsg("authMsg", authErrorText(err));
    diag(`Falha ao iniciar app após login: ${err.code || "sem-codigo"} | ${err.message || err}`);
    setScreen(true);
  }
});

bindEvents();
