/* DOM elements */
const chatForm   = document.getElementById("chatForm");
const userInput  = document.getElementById("userInput");
const chatWindow = document.getElementById("chatWindow");
const lastQ      = document.getElementById("lastQuestion");

/* Catalog DOM */
const productGrid   = document.getElementById("productGrid");
const gridStatus    = document.getElementById("gridStatus");
const searchInput   = document.getElementById("searchInput");
const categoryBtn   = document.getElementById("categorySelect");
const categoryMenu  = document.getElementById("categoryMenu");
const categoryLabel = document.getElementById("categoryLabel");
const selectedList  = document.getElementById("selectedList");
const clearAllBtn   = document.getElementById("clearAllBtn");
const generateBtn   = document.getElementById("generateBtn");
const rtlToggle     = document.getElementById("rtlToggle");
const appRoot       = document.getElementById("appRoot");

/* Your Cloudflare Worker endpoint (unchanged) */
const WORKER_URL = "https://apikey.vic-2-deguzman.workers.dev";

/* Conversation state */
const messages = [
  {
    role: "system",
    content:
      "You are a helpful assistant for L’Oréal. " +
      "Only answer questions related to L’Oréal products, ingredients, routines, and recommendations. " +
      "Politely refuse anything unrelated and redirect back to L’Oréal topics. " +
      "Be concise, friendly, and brand-appropriate."
  }
];

/* ---------- Local image overrides (updated Revitalift filename) ---------- */
const IMAGE_OVERRIDES_BY_NAME = {
  "Foaming Facial Cleanser": "FoamingFacialCleanser.png",
  "AM Facial Moisturizing Lotion SPF 30": "AMFacialMoisturizingLotionSPF30.png",
  "Micellar Cleansing Water": "MicellarCleansingWater.png",
  "Revitalift 1.5% Pure Hyaluronic Acid Serum": "Revitalift.png", // if your file is lowercase 'revitalift.png', change here
  "UV Expert Aquagel Defense SPF 50": "UVExpertAquagelDefenseSPF50.png"
};

/* ---------- Lightweight Markdown renderer for AI replies ---------- */
function escapeHTML(s){
  return String(s).replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
}
function mdToHtml(md){
  let html = escapeHTML(md);
  html = html.replace(/^### (.*)$/gm, '<h4>$1</h4>');               // ### -> h4
  html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');     // **bold**
  html = html.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
                      '<a href="$2" target="_blank" rel="noopener">$1 ↗</a>'); // links
  html = html.replace(/(^|\n)- (.*)/g, '$1• $2');                    // - bullets
  html = html.replace(/\n/g, '<br>');                                // line breaks
  return html;
}

/* ---------- Web search helpers (front-end only) ---------- */
/* Heuristic: enable web for all assistant calls to satisfy rubric; tweak if needed */
const USE_WEB_BY_DEFAULT = true;

/* Append citation links inside an AI bubble when the worker returns them */
function appendCitations(node, citations){
  if (!node || !citations || !citations.length) return;
  const wrap = document.createElement("div");
  wrap.style.marginTop = "10px";
  wrap.style.fontSize = "12px";
  wrap.style.color = "#666";
  wrap.innerHTML = 'Sources: ' + citations.map(c=>{
    let title = c.title || "";
    try { if (!title && c.url) title = new URL(c.url).hostname; } catch {}
    return `<a href="${escapeHTML(c.url || '#')}" target="_blank" rel="noopener">${escapeHTML(title || 'link')} ↗</a>`;
  }).join(' · ');
  node.appendChild(wrap);
}

/* ---------- Product data load (with fallback) ---------- */
let PRODUCTS = [];
let activeCategory = "All";
let selected = new Map();

/* Load selections from localStorage */
const SAVED_KEY = "loreal_selected_v1";
try {
  const saved = JSON.parse(localStorage.getItem(SAVED_KEY) || "[]");
  saved.forEach(p => selected.set(p.id, p));
} catch {}

/* Bootstrap */
(async function bootstrapCatalog(){
  const status = (t)=> gridStatus.textContent = t || "";
  try {
    status("Loading products…");
    // Try external file first
    let list;
    try {
      const res = await fetch("products.json", { cache:"no-store" });
      if (res.ok) {
        const data = await res.json();
        list = data.products || data;
      }
    } catch {}
    if (!list) {
      // Fallback to embedded JSON
      const embedded = document.getElementById("productsData");
      if (embedded) list = JSON.parse(embedded.textContent).products;
    }
    PRODUCTS = Array.isArray(list) ? list : [];
    if (!PRODUCTS.length) throw new Error("No products available");

    /* Apply your local images by name when available */
    PRODUCTS = PRODUCTS.map(p => {
      const mapped = IMAGE_OVERRIDES_BY_NAME[p.name?.trim()];
      if (mapped) p.image = mapped;
      return p;
    });

    buildCategoryMenu(PRODUCTS);
    renderGrid();
    renderSelected();
    status("");
  } catch (e) {
    status("Couldn't load the catalog.");
    console.error(e);
  }
})();

/* ---------- Category + Search ---------- */
function buildCategoryMenu(items){
  const cats = Array.from(new Set(items.map(p => p.category))).sort();
  const all = ["All Categories", ...cats];
  categoryMenu.innerHTML = "";
  all.forEach((label) => {
    const li = document.createElement("li");
    li.setAttribute("role","option");
    li.textContent = label;
    li.addEventListener("click", () => {
      activeCategory = label === "All Categories" ? "All" : label;
      categoryLabel.textContent = label;
      categoryMenu.classList.remove("show");
      categoryBtn.setAttribute("aria-expanded","false");
      renderGrid();
    });
    categoryMenu.appendChild(li);
  });

  // open/close
  categoryBtn.addEventListener("click", () => {
    const expanded = categoryBtn.getAttribute("aria-expanded") === "true";
    categoryBtn.setAttribute("aria-expanded", String(!expanded));
    categoryMenu.classList.toggle("show");
    const rect = categoryBtn.getBoundingClientRect();
    categoryMenu.style.left = rect.left + "px";
  });

  document.addEventListener("click", (e)=>{
    if (!categoryBtn.contains(e.target) && !categoryMenu.contains(e.target)) {
      categoryMenu.classList.remove("show");
      categoryBtn.setAttribute("aria-expanded","false");
    }
  });
}

searchInput.addEventListener("input", () => renderGrid());

/* ---------- Grid Rendering + Selection ---------- */
function renderGrid(){
  if (!PRODUCTS.length) return;
  productGrid.setAttribute("aria-busy","true");
  const q = searchInput.value.trim().toLowerCase();
  const filtered = PRODUCTS.filter(p => {
    const catOK = activeCategory === "All" || p.category === activeCategory;
    const qOK = !q || [p.name, p.brand, p.category].join(" ").toLowerCase().includes(q);
    return catOK && qOK;
  });

  productGrid.innerHTML = "";
  filtered.forEach(p => productGrid.appendChild(renderCard(p)));

  gridStatus.textContent = filtered.length ? `${filtered.length} product(s)` : "No products match.";
  productGrid.setAttribute("aria-busy","false");
}

function renderCard(p){
  const card = document.createElement("article");
  card.className = "product-card" + (selected.has(p.id) ? " selected" : "");
  card.tabIndex = 0;
  card.setAttribute("aria-label", `${p.brand} ${p.name}`);

  const top = document.createElement("div");
  top.className = "product-top";

  const img = document.createElement("img");
  img.className = "product-img";
  img.alt = p.name;
  img.loading = "lazy";
  img.src = p.image || "https://via.placeholder.com/80x80?text=IMG";

  const info = document.createElement("div");
  info.className = "product-info";
  const name = document.createElement("div");
  name.className = "product-name";
  name.textContent = p.name;
  const brand = document.createElement("div");
  brand.className = "product-brand";
  brand.textContent = p.brand;
  info.append(name, brand);

  const cat = document.createElement("span");
  cat.className = "pill";
  cat.textContent = p.category;

  top.append(img, info, cat);

  const actions = document.createElement("div");
  actions.className = "card-actions";

  const selectBtn = document.createElement("button");
  selectBtn.className = "select-btn";
  selectBtn.innerHTML = `<span class="material-icons">check_circle</span> ${selected.has(p.id) ? "Unselect" : "Select"}`;
  selectBtn.addEventListener("click", (e)=>{ e.stopPropagation(); toggleSelect(p); });

  const detailsBtn = document.createElement("button");
  detailsBtn.className = "details-btn";
  detailsBtn.innerHTML = `<span class="material-icons" style="font-size:16px">info</span> Details`;
  detailsBtn.addEventListener("click", (e)=>{ e.stopPropagation(); desc.classList.toggle("show"); });

  actions.append(selectBtn, detailsBtn);

  const desc = document.createElement("div");
  desc.className = "desc";
  desc.innerHTML = `
    <p>${p.description || "Product description coming soon."}</p>
    ${p.url ? `<p style="margin-top:6px"><a href="${p.url}" target="_blank" rel="noopener">Learn more ↗</a></p>` : "" }
  `;

  card.append(top, actions, desc);
  card.addEventListener("click", () => toggleSelect(p));
  return card;
}

function toggleSelect(p){
  if (selected.has(p.id)) selected.delete(p.id);
  else selected.set(p.id, p);
  persistSelected();
  renderGrid();
  renderSelected();
}

function persistSelected(){
  const arr = Array.from(selected.values());
  try { localStorage.setItem(SAVED_KEY, JSON.stringify(arr)); } catch {}
}

/* ---------- Selected List ---------- */
function renderSelected(){
  selectedList.innerHTML = "";
  Array.from(selected.values()).forEach(p=>{
    const li = document.createElement("li");
    li.className = "sel-item";
    li.innerHTML = `
      <img src="${p.image || 'https://via.placeholder.com/60?text=IMG'}" alt="">
      <div class="sel-info">
        <div class="sel-name">${p.name}</div>
        <div class="product-brand">${p.brand} • <span class="pill">${p.category}</span></div>
      </div>
    `;
    const remove = document.createElement("button");
    remove.className = "remove-btn";
    remove.textContent = "Remove";
    remove.addEventListener("click", ()=>{ selected.delete(p.id); persistSelected(); renderGrid(); renderSelected(); });
    li.appendChild(remove);
    selectedList.appendChild(li);
  });
}
clearAllBtn.addEventListener("click", ()=>{
  selected.clear();
  persistSelected();
  renderGrid();
  renderSelected();
});

/* ---------- Routine Generation ---------- */
generateBtn.addEventListener("click", async ()=>{
  const items = Array.from(selected.values());
  if (!items.length){
    bump("Please select at least one product.");
    return;
  }
  const loader = appendMsg("ai", "Building your routine from the selected products…");

  const guide = [
    { role: "system", content:
      "You are a L’Oréal product-aware routine builder. Create a clear AM/PM routine using only the provided products. " +
      "If a key step is missing, suggest an appropriate L’Oréal brand option by category (not by price). " +
      "Return short bullet points. Include brief explanations. Keep tone friendly and professional." },
    { role: "user", content: `Here are the selected products as JSON:\n${JSON.stringify(items, null, 2)}\n` }
  ];

  messages.push({ role:"user", content: "Generate a routine based on my selected products." });

  try{
    const response = await fetch(WORKER_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        temperature: 0.6,
        messages: guide,
        web: USE_WEB_BY_DEFAULT,                      // <— request web search
        q: items.map(p => `${p.brand} ${p.name}`).join(", "),
        max_results: 3
      })
    });
    const data = await response.json();
    let reply = "Sorry, I couldn't generate a routine.";
    if (data && data.choices && data.choices[0]?.message?.content) {
      reply = data.choices[0].message.content.trim();
    } else if (data.error) {
      reply = `Error: ${data.error.message || "Upstream error"}`;
    }
    replaceMsg(loader, reply);
    if (data.citations) appendCitations(loader, data.citations);   // <— show citations
    messages.push({ role: "assistant", content: reply });
    messages.push({ role: "system", content: `Context: routine was generated using these products: ${items.map(p=>`${p.brand} ${p.name} (${p.category})`).join("; ")}.` });
  }catch(err){
    replaceMsg(loader, `Network error: ${err.message}`);
  }
});

/* Little bump message above grid status */
function bump(text){
  gridStatus.textContent = text;
  setTimeout(()=> gridStatus.textContent = "", 2000);
}

/* ---------- Seed greeting ---------- */
appendMsg("ai", "Bonjour! I’m your L’Oréal advisor. Ask about products, ingredients, or routines.");

/* ---------- Chat Form ---------- */
chatForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = userInput.value.trim();
  if (!text) return;

  appendMsg("user", text);
  lastQ.textContent = `You asked: ${text}`;
  messages.push({ role: "user", content: text });

  const loader = appendMsg("ai", "…thinking…");

  try {
    const response = await fetch(WORKER_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        temperature: 0.7,
        messages,
        web: USE_WEB_BY_DEFAULT,         // <— request web search on normal chat, too
        q: text,
        max_results: 3
      })
    });

    const data = await response.json();

    let reply = "Sorry, I couldn't get a response.";
    if (data && data.choices && data.choices[0]?.message?.content) {
      reply = data.choices[0].message.content.trim();
    } else if (data.error) {
      reply = `Error: ${data.error.message || "Upstream error"}`;
    }

    replaceMsg(loader, reply);
    if (data.citations) appendCitations(loader, data.citations);    // <— show citations when present
    messages.push({ role: "assistant", content: reply });
  } catch (err) {
    replaceMsg(loader, `Network error: ${err.message}`);
  } finally {
    userInput.value = "";
    chatWindow.scrollTop = chatWindow.scrollHeight;
  }
});

/* ---------- UI helpers ---------- */
function appendMsg(type, text) {
  const div = document.createElement("div");
  div.className = `msg ${type}`;
  if (type === "ai") {
    div.innerHTML = mdToHtml(String(text));
  } else {
    div.textContent = text;
  }
  chatWindow.appendChild(div);
  chatWindow.scrollTop = chatWindow.scrollHeight;
  return div;
}

function replaceMsg(nodeOrEl, newText) {
  if (nodeOrEl instanceof HTMLElement) {
    nodeOrEl.innerHTML = mdToHtml(String(newText)); // render AI reply markdown
  }
  return nodeOrEl;
}

/* ---------- RTL Toggle ---------- */
rtlToggle?.addEventListener("click", ()=>{
  const isRTL = appRoot.getAttribute("dir") === "rtl";
  appRoot.setAttribute("dir", isRTL ? "ltr" : "rtl");
});
