const STORAGE_KEY="furima_ultimate_fast_no_ocr_v2";
const TEMPLATE_KEY="furima_ultimate_template_v1";
let items=[];
let currentImages=[];
let deferredPrompt=null;
let lastSuggestedPrice=0;
let currentScreenshot="";

const $=id=>document.getElementById(id);
const yen=n=>`${Number(n||0).toLocaleString()}円`;
const escapeHtml=str=>String(str??"").replace(/[&<>"']/g,s=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[s]));

const replyTemplates={
 discount_ok:{label:"値下げOK",cls:"hot",build:m=>`コメントありがとうございます。\n${m?m+"まででしたら":"少しでしたら"}お値下げ可能です。\nご検討よろしくお願いいたします。`},
 discount_ng:{label:"値下げ不可",cls:"",build:()=>`コメントありがとうございます。\n申し訳ありませんが、こちらはすでにお安く出品しているため、これ以上のお値下げは難しいです。\n現在価格でご検討いただけますと幸いです。`},
 counter:{label:"提案返し",cls:"hot",build:m=>`コメントありがとうございます。\n${m||"お気持ち程度"}でしたらお値下げ可能です。\nよろしければ価格変更いたしますので、お返事ください。`},
 buy:{label:"即購入OK",cls:"buy",build:()=>`コメントありがとうございます。\n即購入OKです。\nそのままご購入いただいて大丈夫です。`},
 stock:{label:"在庫あり",cls:"buy",build:()=>`コメントありがとうございます。\n在庫ございます。\nご検討よろしくお願いいたします。`},
 reserve:{label:"取り置き",cls:"",build:m=>`コメントありがとうございます。\n${m?m+"まで":"短期間でしたら"}お取り置き可能です。\nご購入予定日を教えていただけますでしょうか。`},
 shipping:{label:"発送予定",cls:"",build:m=>`コメントありがとうございます。\n${m||"ご購入後1〜2日以内"}に発送予定です。\nよろしくお願いいたします。`},
 thanks:{label:"購入後お礼",cls:"buy",build:()=>`この度はご購入ありがとうございます。\n丁寧に梱包して発送いたします。\n発送完了後に改めてご連絡いたしますので、よろしくお願いいたします。`},
 packing:{label:"梱包説明",cls:"",build:()=>`コメントありがとうございます。\n水濡れ対策を行い、丁寧に梱包して発送いたします。\nご安心ください。`},
 decline:{label:"丁寧にお断り",cls:"",build:()=>`コメントありがとうございます。\n申し訳ありませんが、今回はご希望に添えません。\nまた機会がありましたらよろしくお願いいたします。`}
};

function toast(msg){const el=$("toast");el.textContent=msg;el.hidden=false;setTimeout(()=>el.hidden=true,1500);}
async function copyText(text){try{await navigator.clipboard.writeText(text);toast("コピーしました");if(navigator.vibrate)navigator.vibrate(35);}catch(e){toast("コピーできない場合は本文を選択してください");}}

function renderQuickReplies(){
 const grid=$("quickReplyGrid");
 grid.innerHTML=Object.entries(replyTemplates).map(([k,t])=>`<button type="button" class="${t.cls||""}" data-reply="${k}">${t.label}</button>`).join("");
 grid.querySelectorAll("button").forEach(btn=>btn.onclick=()=>{const text=replyTemplates[btn.dataset.reply].build($("replyMemo").value.trim());$("replyOutput").value=text;copyText(text);});
}

function calcPrices(cost,shipping,feeRate){
 cost=Number(cost||0);shipping=Number(shipping||0);feeRate=Number(feeRate||10)/100;
 const base=cost+shipping;
 const breakEven=Math.ceil(base/(1-feeRate));
 const quick=Math.ceil(breakEven*1.15/10)*10;
 const normal=Math.ceil(breakEven*1.35/10)*10;
 const high=Math.ceil(breakEven*1.6/10)*10;
 return{breakEven,quick,normal,high};
}
function suggestPrice(){
 const cost=$("cost").value,shipping=$("shipping").value;
 if(!Number(cost)){toast("仕入れ価格を入力してください");return;}
 const p=calcPrices(cost,shipping,$("feeRate").value);
 lastSuggestedPrice=p.normal; updateTopAIScore();
 $("priceResult").innerHTML=`<strong>赤字回避ライン：${yen(p.breakEven)}</strong>\n早く売りたい：${yen(p.quick)}\nおすすめ：${yen(p.normal)}\n高めスタート：${yen(p.high)}\n\n👉 迷ったら「おすすめ」で出して、反応が弱ければ少し下げるのが安全です。`;
}
function parseMarketPrices(text){return(text||"").replace(/[，、\n\r\t]/g,",").split(",").map(v=>Number(String(v).replace(/[^\d]/g,""))).filter(v=>v>0).sort((a,b)=>a-b);}
function marketAI(){
 const prices=parseMarketPrices($("marketPrices").value);
 const plan=Number($("planPrice").value||$("listingPrice").value||0);
 if(prices.length<2){toast("相場価格を2つ以上入れてください");return;}
 if(!plan){toast("出品予定価格を入力してください");return;}
 const min=prices[0],max=prices[prices.length-1],avg=Math.round(prices.reduce((a,b)=>a+b,0)/prices.length),mid=prices[Math.floor(prices.length/2)];
 const diff=Math.round(((plan-avg)/avg)*100);
 let judge="○ 相場内",advice="相場から大きく外れていません。写真とタイトルで差をつけるのがおすすめです。";
 if(plan<=min){judge="🔥 売れやすい";advice="相場の下限付近です。早く売りたい時に向いています。";}
 else if(plan<avg*.95){judge="◎ やや売れやすい";advice="平均より少し安めです。回転重視なら良い設定です。";}
 else if(plan>avg*1.18){judge="△ 高め";advice="相場より高めです。値下げ交渉前提か、写真・説明文で理由を補強しましょう。";}
 else if(plan>=max){judge="⚠ かなり高め";advice="相場上限以上です。売れにくい可能性があります。";}
 updateTopAIScore();
 $("marketResult").innerHTML=`<strong>${judge}</strong>\n相場下限：${yen(min)}\n相場中央値：${yen(mid)}\n相場平均：${yen(avg)}\n相場上限：${yen(max)}\n予定価格：${yen(plan)}（平均比 ${diff>0?"+":""}${diff}%）\n\n👉 ${advice}`;
}

function predictSell(item){
 let score=0;const price=Number(item.listingPrice||0),cost=Number(item.cost||0);
 if(price>0&&price<3000)score+=3;else if(price<8000)score+=2;else score+=1;
 const margin=price?(price-cost)/price:0;
 if(margin>.45)score+=3;else if(margin>.25)score+=2;else score+=1;
 if((item.title||"").length>=12)score+=1;
 if((item.images||[]).length>=3)score+=1;
 if((item.description||"").length>=60)score+=1;
 let label="△ 売れにくい";if(score>=8)label="🔥 売れやすい";else if(score>=6)label="◎ やや売れやすい";else if(score>=4)label="○ 普通";
 let advice="タイトル・写真・説明文をもう少し強化すると良くなります。";
 if(price>10000)advice="高額商品は値下げ交渉前提で、状態説明と写真を多めにすると安心感が出ます。";
 else if(price<2000)advice="低価格帯は回転重視。返信の速さと発送予定の明記が効きます。";
 else if(score>=6)advice="価格と情報量のバランスが良いです。早めの返信で成約率を上げましょう。";
 return{score,label,advice};
}

function generateTitle(){
 const cat=$("category").value,cond=$("condition").value;
 const base=($("title").value||"").trim();
 const price=Number($("listingPrice").value||0);
 const words={
  "スマホ・家電・カメラ":["動作確認済み","すぐ使える","人気モデル"],
  "テレビ・オーディオ・カメラ":["動作確認済み","付属品あり","きれいめ"],
  "レディース・メンズ（ファッション）":["着回しやすい","シンプル","人気カラー"],
  "ベビー・キッズ・マタニティ":["まとめ買い歓迎","使いやすい","状態良好"],
  "ゲーム・おもちゃ":["動作確認済み","即購入OK","コレクション"],
  "本・雑誌・コミック":["読みやすい","まとめ買い歓迎","状態良好"],
  "車・バイク・自転車":["実用品","取付簡単","状態良好"],
  "家具・インテリア":["インテリアに合う","シンプル","使いやすい"],
  "コスメ・美容・ヘアケア":["人気","使いやすい","自宅保管"],
  "その他":["状態良好","即購入OK","早い者勝ち"]
 };
 const sample={
  "スマホ・家電・カメラ":"サンプル家電 A",
  "テレビ・オーディオ・カメラ":"サンプルオーディオ A",
  "レディース・メンズ（ファッション）":"サンプルウェア A",
  "ベビー・キッズ・マタニティ":"サンプルキッズ用品 A",
  "ゲーム・おもちゃ":"サンプルホビー A",
  "本・雑誌・コミック":"サンプルブック A",
  "車・バイク・自転車":"サンプルカー用品 A",
  "家具・インテリア":"サンプルインテリア A",
  "コスメ・美容・ヘアケア":"サンプルコスメ A"
 };
 const name=base || sample[cat] || "サンプル商品 A";
 const w=words[cat]||words["その他"];
 const priceWord=price && price<2000 ? "お買い得" : price>=8000 ? "しっかり梱包" : "即購入OK";
 const condShort=cond.replace("目立った傷や汚れなし","美品寄り").replace("新品・未使用","新品");
 const patterns=[
  `${name} ${condShort} ${w[0]}`,
  `${name} ${w[1]} ${priceWord}`,
  `${name} ${cat.split("・")[0]} ${w[2]}`,
  `${name} 早い者勝ち`
 ].map(s=>s.replace(/\s+/g," ").trim().slice(0,40));
 $("title").value=patterns[0];
 showTitleCandidates([...new Set(patterns)]);
 updateTopAIScore();
}
function generateDescription(){
 const title=$("title").value||"商品",cond=$("condition").value,cat=$("category").value,price=$("listingPrice").value;
 const memo=$("memo").value.trim();
 $("description").value=`${title}です。

【カテゴリ】
${cat}

【状態】
${cond}

【おすすめポイント】
・すぐに使いやすい商品です
・写真のものがすべてです
・丁寧に梱包して発送します
${price?`
【価格】
${yen(price)}
`:""}${memo?`
【補足】
${memo}
`:""}
自宅保管品のため、細かな状態が気になる方は写真をご確認ください。
即購入OKです。よろしくお願いいたします。`;
}

function compressImage(file,maxSize=800,quality=.68){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=e=>{const img=new Image();img.onload=()=>{const scale=Math.min(1,maxSize/Math.max(img.width,img.height));const canvas=document.createElement("canvas");canvas.width=Math.round(img.width*scale);canvas.height=Math.round(img.height*scale);canvas.getContext("2d").drawImage(img,0,0,canvas.width,canvas.height);resolve(canvas.toDataURL("image/jpeg",quality));};img.onerror=reject;img.src=e.target.result;};reader.onerror=reject;reader.readAsDataURL(file);});}
async function handleImages(e){const files=Array.from(e.target.files||[]).slice(0,20-currentImages.length);for(const file of files){try{currentImages.push(await compressImage(file));}catch(err){console.error(err)}}renderImagePreview();}
function renderImagePreview(){
 $("imageCount").textContent=`${currentImages.length} / 20枚`;
 $("imagePreview").innerHTML=currentImages.map((src,i)=>`<div class="image-box"><img src="${src}" alt="商品写真${i+1}"><button type="button" data-del-img="${i}">×</button></div>`).join("");
 $("imagePreview").querySelectorAll("button").forEach(btn=>btn.onclick=()=>{currentImages.splice(Number(btn.dataset.delImg),1);renderImagePreview(); updateTopAIScore();});
}

function saveData(){localStorage.setItem(STORAGE_KEY,JSON.stringify(items));}
function loadData(){try{items=JSON.parse(localStorage.getItem(STORAGE_KEY)||"[]");}catch(e){items=[];}}
function clearForm(){["editId","title","description","listingPrice","itemCost","memo","pasteTextInput"].forEach(id=>{if($(id))$(id).value=""});$("images").value="";currentImages=[];currentScreenshot="";renderImagePreview();renderScreenshotPreview();$("formTitle").textContent="商品を登録";}
function saveItem(){
 const title=$("title").value.trim();if(!title){toast("商品名を入力してください");return;}
 const editId=$("editId").value;
 const data={platform:$("platform").value,category:$("category").value,condition:$("condition").value,title,description:$("description").value.trim(),listingPrice:Number($("listingPrice").value||0),cost:Number($("itemCost").value||0),memo:$("memo").value.trim(),images:[...currentImages]};
 if(editId){const idx=items.findIndex(i=>i.id===editId);if(idx>=0)items[idx]={...items[idx],...data,updatedAt:new Date().toISOString()};}
 else items.unshift({id:Date.now().toString(36),status:"出品中",createdAt:new Date().toISOString(),...data});
 saveData();clearForm();renderAll();toast("保存しました");showTab("home");
}
function editItem(id){
 const i=items.find(x=>x.id===id);if(!i)return;
 $("editId").value=i.id;$("platform").value=i.platform;$("category").value=i.category;$("condition").value=i.condition;$("title").value=i.title;$("description").value=i.description||"";$("listingPrice").value=i.listingPrice||"";$("itemCost").value=i.cost||"";$("memo").value=i.memo||"";currentImages=[...(i.images||[])];renderImagePreview();$("formTitle").textContent="商品を編集";showTab("add");
}
function renderItems(){
 const q=$("searchInput").value.trim().toLowerCase(),status=$("filterStatus").value;
 const filtered=items.filter(i=>(status==="all"||i.status===status)&&[i.title,i.description,i.memo,i.category].join(" ").toLowerCase().includes(q));
 if(!filtered.length){$("itemList").innerHTML=`<div class="empty"><div style="font-size:48px;margin-bottom:12px;opacity:0.8">📦</div><strong style="font-size:18px;color:var(--text)">まだ商品がありません</strong><p class="note" style="margin-top:8px">「登録」タブから最初の出品を追加しましょう！</p><button class="primary" onclick="showTab('add')" style="margin-top:16px;padding:10px 24px">商品を登録する</button></div>`;return;}
 $("itemList").innerHTML=filtered.map(i=>{
  const pred=predictSell(i);
  const cls=i.platform==="メルカリ"?"mercari":i.platform==="ラクマ"?"rakuma":"yahoo";
  const profit=i.status==="売却済み"?Number(i.soldPrice||0)-Number(i.soldFee||0)-Number(i.soldShipping||0)-Number(i.cost||0):0;
  const daysDiff = i.createdAt ? Math.floor((new Date() - new Date(i.createdAt)) / (1000 * 60 * 60 * 24)) : 0;
  const relistBadge = (i.status === "出品中" && daysDiff >= 7) ? `<span class="badge" style="background:#fef08a;color:#854d0e;margin-left:6px;animation:fadeUp 0.5s ease">⏳ ${daysDiff}日経過 (値下げ推奨)</span>` : "";
  return `<article class="item-card ${cls}">
   <div class="item-head"><div><p class="item-title">${escapeHtml(i.title)}</p><span class="note">${escapeHtml(i.platform)} / ${escapeHtml(i.category)}</span></div><div style="text-align:right"><span class="badge ${i.status==="売却済み"?"sold":i.status==="取り下げ"?"withdraw":"listing"}">${i.status}</span>${relistBadge}</div></div>
   ${(i.images||[]).length?`<div class="item-images">${i.images.slice(0,5).map(src=>`<img src="${src}" alt="">`).join("")}</div>`:""}
   <p class="item-desc">${escapeHtml(i.description||"")}</p>
   <div class="price-row"><div class="price-box"><span>出品価格</span><strong>${yen(i.listingPrice)}</strong></div><div class="price-box"><span>仕入れ</span><strong>${yen(i.cost)}</strong></div><div class="price-box"><span>AI判定</span><strong>${pred.label}</strong></div><div class="price-box profit"><span>${i.status==="売却済み"?"利益":"写真"}</span><strong>${i.status==="売却済み"?yen(profit):(i.images||[]).length+"枚"}</strong></div></div>
   <div class="result-box">🤖 ${escapeHtml(pred.advice)}</div>
   <div class="card-actions"><button class="secondary" data-copy-title="${i.id}">題名</button><button class="secondary" data-copy-desc="${i.id}">説明</button><button class="edit-quick-btn" data-quick-edit="${i.id}">修正</button><button class="secondary" data-edit="${i.id}">詳細</button><button class="primary" data-sell="${i.id}">売却</button><button class="delete-btn" data-delete="${i.id}">削除</button></div>
  </article>`;
 }).join("");
 document.querySelectorAll("[data-copy-title]").forEach(b=>b.onclick=()=>copyText(items.find(i=>i.id===b.dataset.copyTitle)?.title||""));
 document.querySelectorAll("[data-copy-desc]").forEach(b=>b.onclick=()=>copyText(items.find(i=>i.id===b.dataset.copyDesc)?.description||""));
 document.querySelectorAll("[data-quick-edit]").forEach(b=>b.onclick=()=>openQuickEdit(b.dataset.quickEdit));
 document.querySelectorAll("[data-edit]").forEach(b=>b.onclick=()=>editItem(b.dataset.edit));
 document.querySelectorAll("[data-delete]").forEach(b=>b.onclick=()=>{if(confirm("この商品を削除しますか？\n削除すると元に戻せません。")){items=items.filter(i=>i.id!==b.dataset.delete);saveData();renderAll();toast("削除しました");}});
 document.querySelectorAll("[data-sell]").forEach(b=>b.onclick=()=>openSellDialog(b.dataset.sell));
}

function openQuickEdit(id){
  const item = items.find(i => i.id === id);
  if(!item) return;

  document.getElementById("quickEditId").value = item.id;
  document.getElementById("quickEditTitle").value = item.title || "";
  document.getElementById("quickEditDescription").value = item.description || "";
  document.getElementById("quickEditPrice").value = item.listingPrice || "";
  document.getElementById("quickEditCost").value = item.cost || "";
  document.getElementById("quickEditMemo").value = item.memo || "";

  document.getElementById("quickEditDialog").showModal();
}

function saveQuickEdit(e){
  e.preventDefault();

  const id = document.getElementById("quickEditId").value;
  const item = items.find(i => i.id === id);
  if(!item) return;

  const title = document.getElementById("quickEditTitle").value.trim();
  if(!title){
    toast("商品名を入力してください");
    return;
  }

  item.title = title;
  item.description = document.getElementById("quickEditDescription").value.trim();
  item.listingPrice = Number(document.getElementById("quickEditPrice").value || 0);
  item.cost = Number(document.getElementById("quickEditCost").value || 0);
  item.memo = document.getElementById("quickEditMemo").value.trim();
  item.updatedAt = new Date().toISOString();

  saveData();
  document.getElementById("quickEditDialog").close();
  renderAll();
  toast("修正しました");
}

function openSellDialog(id){const i=items.find(x=>x.id===id);if(!i)return;$("sellId").value=id;$("soldPrice").value=i.listingPrice||"";$("soldShipping").value="";updateSellPreview();$("sellDialog").showModal();}
function updateSellPreview(){const item=items.find(i=>i.id===$("sellId").value)||{};const sold=Number($("soldPrice").value||0),fee=Math.floor(sold*Number($("soldFeeRate").value||10)/100),ship=Number($("soldShipping").value||0),profit=sold-fee-ship-Number(item.cost||0);$("sellPreview").innerHTML=`手数料：${yen(fee)}\n利益：<strong>${yen(profit)}</strong>`;}
function confirmSell(e){e.preventDefault();const item=items.find(i=>i.id===$("sellId").value);if(!item)return;const sold=Number($("soldPrice").value||0);item.status="売却済み";item.soldPrice=sold;item.soldFee=Math.floor(sold*Number($("soldFeeRate").value||10)/100);item.soldShipping=Number($("soldShipping").value||0);item.soldAt=new Date().toISOString();saveData();$("sellDialog").close();renderAll();toast("売却済みにしました");if(navigator.vibrate)navigator.vibrate([40,30,70]);}
function itemProfit(i){
  return Number(i.soldPrice||0)-Number(i.soldFee||0)-Number(i.soldShipping||0)-Number(i.cost||0);
}
function profitRate(i){
  const sold=Number(i.soldPrice||0);
  return sold ? Math.round(itemProfit(i)/sold*100) : 0;
}
function monthKey(dateText){
  const d=dateText?new Date(dateText):new Date();
  if(Number.isNaN(d.getTime())) return "不明";
  return d.getFullYear() + "-" + String(d.getMonth()+1).padStart(2,"0");
}
function hourKey(dateText){
  const d=dateText?new Date(dateText):new Date();
  if(Number.isNaN(d.getTime())) return "不明";
  const h=d.getHours();
  const end=(h+2)%24;
  return String(h).padStart(2,"0") + ":00-" + String(end).padStart(2,"0") + ":00";
}
function recentMonths(n=6){
  const arr=[]; const d=new Date();
  for(let i=n-1;i>=0;i--){
    const x=new Date(d.getFullYear(),d.getMonth()-i,1);
    arr.push(x.getFullYear() + "-" + String(x.getMonth()+1).padStart(2,"0"));
  }
  return arr;
}
function drawBarChart(canvas, labels, datasets, title){
  if(!canvas) return;
  const ctx=canvas.getContext("2d");
  const dpr=window.devicePixelRatio||1;
  const rect=canvas.getBoundingClientRect();
  const w=Math.max(320, Math.floor(rect.width||canvas.parentElement?.clientWidth||320));
  const h=230;
  canvas.width=w*dpr; canvas.height=h*dpr; canvas.style.height=h+"px";
  ctx.setTransform(dpr,0,0,dpr,0,0);
  ctx.clearRect(0,0,w,h);
  const text=getComputedStyle(document.body).getPropertyValue("--text").trim()||"#111";
  const muted=getComputedStyle(document.body).getPropertyValue("--muted").trim()||"#666";
  const grid="rgba(127,127,127,.22)";
  ctx.fillStyle=text; ctx.font="700 13px sans-serif"; ctx.fillText(title||"",12,18);
  if(!labels.length){ctx.fillStyle=muted;ctx.font="13px sans-serif";ctx.fillText("売却済みデータが増えると表示されます",12,64);return;}
  const all=datasets.flatMap(d=>d.data).map(v=>Number(v)||0);
  const max=Math.max(...all.map(v=>Math.abs(v)),1);
  const left=42,right=12,top=34,bottom=48;
  const chartW=w-left-right, chartH=h-top-bottom;
  ctx.strokeStyle=grid; ctx.lineWidth=1; ctx.font="11px sans-serif"; ctx.fillStyle=muted;
  for(let g=0;g<=3;g++){
    const y=top+chartH*(g/3); ctx.beginPath();ctx.moveTo(left,y);ctx.lineTo(w-right,y);ctx.stroke();
    const val=Math.round(max*(1-g/3));ctx.fillText(String(val),6,y+4);
  }
  const groupW=chartW/labels.length;
  const barGap=4;
  const barW=Math.max(8,(groupW-10)/Math.max(1,datasets.length)-barGap);
  datasets.forEach((ds,di)=>{
    ctx.fillStyle=ds.color||"rgba(79,70,229,.72)";
    ds.data.forEach((val,i)=>{
      const v=Number(val)||0; const barH=chartH*(Math.abs(v)/max);
      const x=left+i*groupW+5+di*(barW+barGap); const y=top+chartH-barH;
      ctx.fillRect(x,y,barW,Math.max(1,barH));
    });
  });
  ctx.fillStyle=muted; ctx.font="10px sans-serif";
  labels.forEach((lab,i)=>{
    const x=left+i*groupW+groupW/2; ctx.save();ctx.translate(x,h-20);ctx.rotate(-0.45);ctx.textAlign="right";ctx.fillText(String(lab),0,0);ctx.restore();
  });
  datasets.forEach((ds,j)=>{
    ctx.fillStyle=ds.color||"rgba(79,70,229,.72)"; ctx.fillRect(left+j*88,h-12,10,10);
    ctx.fillStyle=muted; ctx.font="11px sans-serif"; ctx.fillText(ds.label,left+14+j*88,h-3);
  });
}
function buildInsightText({sold,sales,profit,cats,timeSlots,monthly}){
  if(!sold.length) return "売却済みデータが増えると、売上・利益・売れやすい時間帯・カテゴリ傾向を自動分析します。";
  const avg=Math.round(profit/sold.length);
  const rate=sales?Math.round(profit/sales*100):0;
  const bestCat=Object.entries(cats).sort((a,b)=>b[1].profit-a[1].profit)[0];
  const bestTime=Object.entries(timeSlots).sort((a,b)=>b[1].count-a[1].count || b[1].profit-a[1].profit)[0];
  const last=Object.entries(monthly).sort((a,b)=>a[0].localeCompare(b[0])).slice(-2);
  let trend="";
  if(last.length>=2){const diff=last[1][1].profit-last[0][1].profit;trend=diff>=0?"前月比で利益が"+yen(diff)+"伸びています。":"前月比で利益が"+yen(Math.abs(diff))+"下がっています。";}
  return "📊 売却"+sold.length+"件、総売上"+yen(sales)+"、総利益"+yen(profit)+"、平均利益"+yen(avg)+"、利益率"+rate+"%です。"+trend+" "+(bestTime?"売れやすい時間帯は「"+bestTime[0]+"」です。":"")+" "+(bestCat?"利益が強いカテゴリは「"+escapeHtml(bestCat[0])+"」です。":"");
}

function renderStats(){
 const sold=items.filter(i=>i.status==="売却済み");
 const sales=sold.reduce((a,i)=>a+Number(i.soldPrice||0),0);
 const fee=sold.reduce((a,i)=>a+Number(i.soldFee||0),0);
 const ship=sold.reduce((a,i)=>a+Number(i.soldShipping||0),0);
 const cost=sold.reduce((a,i)=>a+Number(i.cost||0),0);
 const profit=sales-fee-ship-cost;
 $("sumSales").textContent=yen(sales);$("sumProfit").textContent=yen(profit);$("sumListing").textContent=items.filter(i=>i.status==="出品中").length+"件";$("sumSold").textContent=sold.length+"件";
 const avg=sold.length?Math.round(profit/sold.length):0;
 const max=sold.length?Math.max(...sold.map(itemProfit)):0;
 const rate=sales?Math.round(profit/sales*100):0;
 const listingValue=items.filter(i=>i.status==="出品中").reduce((a,i)=>a+Number(i.listingPrice||0),0);
 const avgSale=sold.length?Math.round(sales/sold.length):0;
 $("analysisGrid").innerHTML=`<div class="analysis-card"><span>平均利益</span><strong>${yen(avg)}</strong></div><div class="analysis-card"><span>最高利益</span><strong>${yen(max)}</strong></div><div class="analysis-card"><span>利益率</span><strong>${rate}%</strong></div><div class="analysis-card"><span>登録数</span><strong>${items.length}件</strong></div><div class="analysis-card"><span>出品中の想定売上</span><strong>${yen(listingValue)}</strong></div><div class="analysis-card"><span>平均販売単価</span><strong>${yen(avgSale)}</strong></div>`;
 const cats={};
 sold.forEach(i=>{cats[i.category]??={count:0,sales:0,profit:0,rateSum:0};const p=itemProfit(i);cats[i.category].count++;cats[i.category].sales+=Number(i.soldPrice||0);cats[i.category].profit+=p;cats[i.category].rateSum+=profitRate(i);});
 const monthly={}; recentMonths(6).forEach(m=>monthly[m]={sales:0,profit:0,count:0});
 const timeSlots={};
 sold.forEach(i=>{const key=monthKey(i.soldAt||i.updatedAt||i.createdAt);monthly[key]??={sales:0,profit:0,count:0};monthly[key].sales+=Number(i.soldPrice||0);monthly[key].profit+=itemProfit(i);monthly[key].count++; const hk=hourKey(i.soldAt||i.updatedAt||i.createdAt);timeSlots[hk]??={count:0,sales:0,profit:0};timeSlots[hk].count++;timeSlots[hk].sales+=Number(i.soldPrice||0);timeSlots[hk].profit+=itemProfit(i);});
 const monthEntries=Object.entries(monthly).sort((a,b)=>a[0].localeCompare(b[0])).slice(-6);
 drawBarChart($("monthlyChart"), monthEntries.map(([m])=>m), [{label:"売上",data:monthEntries.map(([,d])=>d.sales),color:"rgba(79,70,229,.72)"},{label:"利益",data:monthEntries.map(([,d])=>d.profit),color:"rgba(22,163,74,.75)"}], "月別売上・利益");
 const catEntries=Object.entries(cats).sort((a,b)=>b[1].profit-a[1].profit).slice(0,6);
 drawBarChart($("categoryChart"), catEntries.map(([c])=>c.length>8?c.slice(0,8)+"…":c), [{label:"利益",data:catEntries.map(([,d])=>d.profit),color:"rgba(22,163,74,.75)"}], "カテゴリ別利益");
 const insight=buildInsightText({sold,sales,profit,cats,timeSlots,monthly});
 $("analysisComment").innerHTML=insight;
 if($("insightPanel")) $("insightPanel").innerHTML="<strong>AI分析コメント</strong><br>"+insight.replace(/\n/g,"<br>");
 const timeRank=Object.entries(timeSlots).sort((a,b)=>b[1].count-a[1].count || b[1].profit-a[1].profit).slice(0,8);
 $("timeRankingList").innerHTML=timeRank.map(([time,d],idx)=>`<div class="ranking-item"><div class="rank-num">${idx+1}</div><div><strong>${escapeHtml(time)}</strong><span class="rank-sub">売却${d.count}件 / 売上${yen(d.sales)}</span></div><div class="rank-profit">${yen(d.profit)}</div></div>`).join("")||`<div class="empty">売却済みデータが増えると時間帯分析を表示します</div>`;
 const catRank=Object.entries(cats).sort((a,b)=>b[1].profit-a[1].profit || b[1].count-a[1].count).slice(0,10);
 $("categoryRankingList").innerHTML=catRank.map(([cat,d],idx)=>`<div class="ranking-item"><div class="rank-num">${idx+1}</div><div><strong>${escapeHtml(cat)}</strong><span class="rank-sub">売却${d.count}件 / 売上${yen(d.sales)} / 利益率${d.sales?Math.round(d.profit/d.sales*100):0}%</span></div><div class="rank-profit">${yen(d.profit)}</div></div>`).join("")||`<div class="empty">カテゴリランキングはまだありません</div>`;
 const rateRank=sold.map(i=>({...i,profit:itemProfit(i),rate:profitRate(i)})).filter(i=>Number(i.soldPrice||0)>0).sort((a,b)=>b.rate-a.rate || b.profit-a.profit).slice(0,10);
 $("profitRateRankingList").innerHTML=rateRank.map((i,idx)=>`<div class="ranking-item"><div class="rank-num">${idx+1}</div><div><strong>${escapeHtml(i.title)}</strong><span class="rank-sub">${escapeHtml(i.category)} / 利益 ${yen(i.profit)}</span></div><div class="rank-profit rate">${i.rate}%</div></div>`).join("")||`<div class="empty">利益率ランキングはまだありません</div>`;
 $("categoryAnalysisList").innerHTML=Object.entries(cats).sort((a,b)=>b[1].profit-a[1].profit).map(([cat,d])=>`<div class="category-analysis-item"><strong>${escapeHtml(cat)}</strong><div class="row"><span>売却数</span><b>${d.count}件</b></div><div class="row"><span>売上</span><b>${yen(d.sales)}</b></div><div class="row"><span>利益</span><b>${yen(d.profit)}</b></div><div class="row"><span>利益率</span><b>${d.sales?Math.round(d.profit/d.sales*100):0}%</b></div></div>`).join("")||`<div class="empty">カテゴリ分析はまだありません</div>`;
 $("rankingList").innerHTML=sold.map(i=>({...i,profit:itemProfit(i)})).sort((a,b)=>b.profit-a.profit).slice(0,10).map((i,idx)=>`<div class="ranking-item"><div class="rank-num">${idx+1}</div><div><strong>${escapeHtml(i.title)}</strong><br><span class="note">${escapeHtml(i.category)}</span></div><div class="rank-profit">${yen(i.profit)}</div></div>`).join("")||`<div class="empty">ランキングはまだありません</div>`;
 const actions=[];
 const listingCount=items.filter(i=>i.status==="出品中").length;
 if(listingCount>=3) actions.push(["出品中商品を見直す","出品中が"+listingCount+"件あります。反応が弱い商品はタイトル・1枚目写真・価格を見直すと回転しやすくなります。"]);
 if(rate<20 && sold.length) actions.push(["利益率を上げる","利益率が低めです。送料込み価格・仕入れ価格・手数料を確認してください。"]);
 if(catRank[0]) actions.push(["強いカテゴリに寄せる","次の仕入れ候補は「"+catRank[0][0]+"」が有力です。利益と売却数の両方を見て判断できます。"]);
 if(timeRank[0]) actions.push(["出品・値下げ時間を合わせる","売れやすい時間帯は「"+timeRank[0][0]+"」です。この時間帯の前に再出品・値下げ・説明文修正を試せます。"]);
 if(!actions.length) actions.push(["まずは売却データを増やす","売却入力をすると、時間帯分析・カテゴリランキング・利益率ランキングが自動で強化されます。"]);
 if($("actionList")) $("actionList").innerHTML=actions.map(([t,b])=>`<div class="action-item"><strong>${escapeHtml(t)}</strong><span>${escapeHtml(b)}</span></div>`).join("");
}
function bulkImport(){const text=$("bulkInput").value.trim();if(!text){toast("一括追加の内容を入力してください");return;}const blocks=text.split(/\n\s*\n/);let count=0;blocks.forEach(block=>{const lines=block.split("\n").map(s=>s.trim()).filter(Boolean);if(lines.length>=3){const platform=lines[0],title=lines[1],price=Number(lines[lines.length-1].replace(/[^\d]/g,""));const desc=lines.slice(2,-1).join("\n");items.unshift({id:Date.now().toString(36)+Math.random().toString(36).slice(2),platform,category:"その他",condition:"目立った傷や汚れなし",title,description:desc,listingPrice:price,cost:0,memo:"一括追加",images:[],status:"出品中",createdAt:new Date().toISOString()});count++;}});saveData();renderAll();$("bulkInput").value="";toast(`${count}件追加しました`);}
function saveTemplate(){const data={platform:$("platform").value,category:$("category").value,condition:$("condition").value,title:$("title").value,description:$("description").value,listingPrice:$("listingPrice").value,itemCost:$("itemCost").value,memo:$("memo").value};localStorage.setItem(TEMPLATE_KEY,JSON.stringify(data));toast("テンプレ保存しました");}
function loadTemplate(){const data=JSON.parse(localStorage.getItem(TEMPLATE_KEY)||"null");if(!data){toast("保存済みテンプレがありません");return;}Object.entries(data).forEach(([k,v])=>{if($(k))$(k).value=v});toast("テンプレ呼び出ししました");}
function exportJSON(){const blob=new Blob([JSON.stringify({items,exportedAt:new Date().toISOString()},null,2)],{type:"application/json"});downloadBlob(blob,`furima-ultimate-backup-${new Date().toISOString().slice(0,10)}.json`);}
function importJSON(e){const file=e.target.files[0];if(!file)return;const reader=new FileReader();reader.onload=()=>{try{const data=JSON.parse(reader.result);items=Array.isArray(data)?data:(data.items||[]);saveData();renderAll();toast("復元しました");}catch(err){alert("JSONを読み込めませんでした");}};reader.readAsText(file);}
function exportCSV(){const rows=[["販売サイト","カテゴリ","状態","商品名","説明","出品価格","仕入れ","ステータス","売却金額","手数料","送料","利益","メモ"]];items.forEach(i=>{const profit=i.status==="売却済み"?Number(i.soldPrice||0)-Number(i.soldFee||0)-Number(i.soldShipping||0)-Number(i.cost||0):"";rows.push([i.platform,i.category,i.condition,i.title,i.description,i.listingPrice,i.cost,i.status,i.soldPrice||"",i.soldFee||"",i.soldShipping||"",profit,i.memo||""]);});const csv=rows.map(r=>r.map(v=>`"${String(v??"").replace(/"/g,'""')}"`).join(",")).join("\n");downloadBlob(new Blob(["\ufeff"+csv],{type:"text/csv;charset=utf-8"}),"furima-ultimate.csv");}
function downloadBlob(blob,name){const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=name;a.click();URL.revokeObjectURL(a.href);}
function applyTheme(t){document.body.classList.remove("theme-purple","theme-pink","theme-mint","theme-beige","theme-coral","theme-navy","theme-green");document.body.classList.add(t);localStorage.setItem("furima_theme",t);$("themeSelect").value=t;}
function showTab(tab){if(window.navigator.vibrate)navigator.vibrate(30);document.querySelectorAll(".tab").forEach(el=>el.classList.remove("active"));$(`tab-${tab}`).classList.add("active");document.querySelectorAll(".bottom-nav button").forEach(b=>b.classList.toggle("active",b.dataset.tab===tab));window.scrollTo({top:0,behavior:"smooth"});if(tab==="stats")setTimeout(renderStats,80);}
function renderAll(){renderItems();renderStats();}

function updateTopAIScore(){
  const el = document.getElementById("topAiScore");
  const textEl = document.getElementById("topAiScoreText");
  const adviceEl = document.getElementById("topAiScoreAdvice");
  if(!el || !textEl || !adviceEl) return;

  const price = Number((document.getElementById("listingPrice")?.value || document.getElementById("planPrice")?.value || "").trim() || 0);
  const cost = Number((document.getElementById("itemCost")?.value || document.getElementById("cost")?.value || "").trim() || 0);
  const title = document.getElementById("title")?.value || "";
  const images = Array.isArray(currentImages) ? currentImages.length : 0;

  if(!price){
    el.className = "top-ai-score hidden";
    return;
  }

  let score = 0;
  if(price < 3000) score += 3;
  else if(price < 8000) score += 2;
  else score += 1;

  if(cost && price){
    const margin = (price - cost) / price;
    if(margin > 0.45) score += 3;
    else if(margin > 0.25) score += 2;
    else score += 1;
  } else {
    score += 1;
  }

  if(title.length >= 12) score += 1;
  if(images >= 3) score += 1;

  if(score >= 7){
    textEl.textContent = "🔥 売れやすい";
    adviceEl.textContent = "今すぐ出品OK";
    el.className = "top-ai-score ai-high";
  } else if(score >= 5){
    textEl.textContent = "○ 普通";
    adviceEl.textContent = "タイトル・写真で強化";
    el.className = "top-ai-score ai-mid";
  } else {
    textEl.textContent = "△ 売れにくい";
    adviceEl.textContent = "価格見直し推奨";
    el.className = "top-ai-score ai-low";
  }
}




function normalizePastedText(text){
  return String(text||"")
    .replace(/\r/g,"\n")
    .replace(/[\t ]+/g," ")
    .replace(/[￥¥]/g,"円")
    .replace(/，/g,",")
    .split("\n")
    .map(s=>s.trim())
    .filter(Boolean)
    .join("\n");
}

function extractPriceFromText(text){
  const t=String(text||"").replace(/[,，\s]/g,"");
  const yenMatches=[...t.matchAll(/(\d{3,7})円/g)].map(m=>Number(m[1])).filter(n=>n>=100);
  if(yenMatches.length) return Math.max(...yenMatches);
  const label=t.match(/(?:価格|値段|販売価格|税込|送料込み|合計)[:：]?(\d{3,7})/);
  if(label) return Number(label[1]);
  const nums=[...t.matchAll(/\d{3,7}/g)].map(m=>Number(m[0])).filter(n=>n>=300&&n<=999999);
  return nums.length?Math.max(...nums):0;
}

function extractTitleFromText(text){
  const ng=/(送料無料|送料込み|税込|円|価格|購入|カート|いいね|コメント|フォロー|出品|配送|発送|残り|売り切れ|sold|login|ログイン|評価|カテゴリ|商品の状態|もっと見る|ショップ|検索)/i;
  const lines=String(text||"").split("\n")
    .map(s=>s.trim())
    .filter(s=>s.length>=4&&s.length<=55)
    .filter(s=>!ng.test(s))
    .filter(s=>!/^[\d,，.。円￥¥\s]+$/.test(s));
  if(!lines.length) return "";
  return lines.map(line=>{
    let score=0;
    if(/[一-龥ぁ-んァ-ヶA-Za-z0-9]/.test(line)) score+=2;
    if(line.length>=8) score+=2;
    if(line.length<=35) score+=1;
    if(/[【】\[\]（）()]/.test(line)) score+=1;
    if(/新品|美品|未使用|限定|人気|動作確認/.test(line)) score+=1;
    return {line,score};
  }).sort((a,b)=>b.score-a.score)[0].line;
}

function detectCategoryFromText(text){
  const t=String(text||"");
  const map=[
    ["スマホ・家電・カメラ",/(スマホ|iphone|android|カメラ|レンズ|pc|パソコン|ノート|家電|充電器|イヤホン|ヘッドホン|タブレット)/i],
    ["テレビ・オーディオ・カメラ",/(テレビ|オーディオ|スピーカー|アンプ|レコーダー|ヘッドホン|イヤホン|カメラ|レンズ)/i],
    ["レディース・メンズ（ファッション）",/(服|シャツ|パンツ|スカート|バッグ|財布|靴|スニーカー|コート|ジャケット|ワンピース|ブランド)/i],
    ["ベビー・キッズ・マタニティ",/(ベビー|キッズ|子供|マタニティ|おむつ|抱っこ|チャイルド)/i],
    ["ゲーム・おもちゃ",/(ゲーム|switch|playstation|ps4|ps5|おもちゃ|フィギュア|プラモデル|カード)/i],
    ["本・雑誌・コミック",/(本|書籍|漫画|コミック|雑誌|文庫|参考書)/i],
    ["コスメ・美容・ヘアケア",/(コスメ|化粧|美容|リップ|ファンデ|シャンプー|ヘア|香水)/i],
    ["車・バイク・自転車",/(車|バイク|自転車|タイヤ|ホイール|ドラレコ|カー用品|パーツ)/i],
    ["家具・インテリア",/(家具|チェア|テーブル|ソファ|棚|インテリア|照明|収納)/i]
  ];
  const hit=map.find(([,re])=>re.test(t));
  return hit?hit[0]:"その他";
}

function detectConditionFromText(text){
  const t=String(text||"");
  if(/新品|未使用|未開封/.test(t)) return "新品・未使用";
  if(/未使用に近い|ほぼ未使用/.test(t)) return "未使用に近い";
  if(/全体的に状態が悪い|ジャンク|破損|難あり/.test(t)) return "全体的に状態が悪い";
  if(/傷|汚れ|スレ|使用感/.test(t)) return "やや傷や汚れあり";
  return "目立った傷や汚れなし";
}

function buildDescriptionFromText(text,title,price){
  const clean=normalizePastedText(text);
  const lines=clean.split("\n").filter(Boolean)
    .filter(line=>line!==title)
    .filter(line=>!/(ログイン|会員登録|検索|カート|購入手続き|広告|おすすめ|関連商品|もっと見る)/.test(line))
    .slice(0,14);
  const body=lines.join("\n");
  return `${title||"商品"}です。

${price?`【価格の目安】
${yen(price)}

`:""}【商品説明】
${body||"状態は写真をご確認ください。"}

【発送について】
丁寧に梱包して発送します。

※コピー元の内容をもとに整形しています。商品名・価格・状態は必ず確認してから出品してください。`;
}

function showTitleCandidates(patterns){
  let box=document.getElementById("titleCandidates");
  if(!box){
    box=document.createElement("div");
    box.id="titleCandidates";
    box.className="title-candidate-row";
    const titleInput=document.getElementById("title");
    titleInput?.insertAdjacentElement("afterend",box);
  }
  box.innerHTML=patterns.slice(0,4).map(t=>`<button type="button" data-title-candidate="${escapeHtml(t)}">${escapeHtml(t)}</button>`).join("");
  box.querySelectorAll("button").forEach(btn=>btn.onclick=()=>{document.getElementById("title").value=btn.textContent;updateTopAIScore();toast("タイトルを反映しました");});
}

function pasteAiFill(){
  const raw=document.getElementById("pasteTextInput")?.value||"";
  const text=normalizePastedText(raw);
  if(!text){toast("文章を貼り付けてください");return;}
  const title=extractTitleFromText(text)||"サンプル商品 A";
  const price=extractPriceFromText(text);
  const category=detectCategoryFromText(text);
  const condition=detectConditionFromText(text);
  document.getElementById("title").value=title;
  if(price){document.getElementById("listingPrice").value=price; const plan=document.getElementById("planPrice"); if(plan) plan.value=price;}
  document.getElementById("category").value=category;
  document.getElementById("condition").value=condition;
  document.getElementById("description").value=buildDescriptionFromText(text,title,price);
  const candidates=[
    `${title} ${condition.replace("目立った傷や汚れなし","美品寄り")}`,
    `${title} 即購入OK`,
    `${title} ${category.split("・")[0]} 状態良好`,
    `${title} 早い者勝ち`
  ].map(s=>s.replace(/\s+/g," ").trim().slice(0,40));
  showTitleCandidates([...new Set(candidates)]);
  updateTopAIScore();
  toast("コピペから自動入力しました");
}

async function setScreenshotFromFile(file){
  if(!file) return;
  try{
    currentScreenshot=await compressImage(file,1100,.72);
    renderScreenshotPreview();
    toast("スクショを取り込みました");
  }catch(err){console.error(err);toast("スクショを読み込めませんでした");}
}

function renderScreenshotPreview(){
  const preview=document.getElementById("screenshotPreview");
  if(!preview) return;
  if(!currentScreenshot){
    preview.className="screenshot-preview empty-shot";
    preview.textContent="ここにスクショを貼り付けできます（PCは Ctrl+V）";
    return;
  }
  preview.className="screenshot-preview";
  preview.innerHTML=`<img src="${currentScreenshot}" alt="スクショプレビュー">`;
}

function addScreenshotToPhotos(){
  if(!currentScreenshot){toast("先にスクショを取り込んでください");return;}
  if(currentImages.length>=20){toast("写真は最大20枚です");return;}
  currentImages.push(currentScreenshot);
  renderImagePreview();
  updateTopAIScore();
  toast("スクショを商品写真に追加しました");
}

function handleScreenshotInput(e){
  const file=e.target.files&&e.target.files[0];
  setScreenshotFromFile(file);
  e.target.value="";
}

function setupPasteAndDrop(){
  document.addEventListener("paste",e=>{
    const active=document.activeElement;
    const isTyping=active&&(active.tagName==="INPUT"||active.tagName==="TEXTAREA");
    const items=Array.from(e.clipboardData?.items||[]);
    const imageItem=items.find(item=>item.type&&item.type.startsWith("image/"));
    if(imageItem){
      const file=imageItem.getAsFile();
      setScreenshotFromFile(file);
      if(!isTyping) e.preventDefault();
    }
  });
  const zone=document.getElementById("screenshotDropZone");
  if(!zone) return;
  ["dragenter","dragover"].forEach(ev=>zone.addEventListener(ev,e=>{e.preventDefault();zone.classList.add("dragover");}));
  ["dragleave","drop"].forEach(ev=>zone.addEventListener(ev,e=>{e.preventDefault();zone.classList.remove("dragover");}));
  zone.addEventListener("drop",e=>{
    const file=Array.from(e.dataTransfer?.files||[]).find(f=>f.type.startsWith("image/"));
    setScreenshotFromFile(file);
  });
}

function calcTargetPrice() {
  const target = Number($("targetProfit").value) || 0;
  const cost = Number($("cost").value) || 0;
  const shipping = Number($("shipping").value) || 0;
  const feeRate = Number($("targetFeeRate").value) || 10;
  if(target === 0) { toast("絶対に欲しい利益額を入力してください"); return; }
  const required = (target + cost + shipping) / (1 - feeRate / 100);
  const price = Math.ceil(required);
  $("targetResult").innerHTML = `目標利益 <b>${yen(target)}</b> を手元に残すには、<br>出品価格：<strong style="font-size:20px;color:var(--green)">${yen(price)}</strong><br>で出品してください。<br><small class="note">（手数料 ${feeRate}% 考慮済み）</small>`;
  $("targetResult").classList.remove("hidden");
}

function init(){
 renderQuickReplies();
setupPasteAndDrop();
loadData();applyTheme(localStorage.getItem("furima_theme")||"theme-purple");renderAll();renderImagePreview();renderScreenshotPreview();
 document.querySelectorAll(".bottom-nav button").forEach(b=>b.onclick=()=>showTab(b.dataset.tab));
 $("copyReplyBtn").onclick=()=>copyText($("replyOutput").value||"コメントありがとうございます。ご検討よろしくお願いいたします。");
 $("priceSuggestBtn").onclick=suggestPrice;$("calcTargetBtn").onclick=calcTargetPrice;$("marketAiBtn").onclick=marketAI;$("generateTitleBtn").onclick=generateTitle;$("generateDescBtn").onclick=generateDescription;$("images").onchange=handleImages; const ss=$("screenshotInput"); if(ss) ss.onchange=handleScreenshotInput; const addSS=$("addScreenshotToPhotosBtn"); if(addSS) addSS.onclick=addScreenshotToPhotos; const pasteBtn=$("pasteAiBtn"); if(pasteBtn) pasteBtn.onclick=pasteAiFill;$("saveBtn").onclick=saveItem;$("clearBtn").onclick=clearForm;$("searchInput").oninput=renderItems;$("filterStatus").onchange=renderItems;$("bulkImportBtn").onclick=bulkImport;$("saveTemplateBtn").onclick=saveTemplate;$("loadTemplateBtn").onclick=loadTemplate;$("exportBtn").onclick=exportJSON;$("importFile").onchange=importJSON;$("csvBtn").onclick=exportCSV;$("deleteAllBtn").onclick=()=>{if(confirm("全データを削除しますか？")){items=[];saveData();renderAll();toast("削除しました");}};
 $("priceSuggestToFormBtn").onclick=()=>{if(lastSuggestedPrice){$("listingPrice").value=lastSuggestedPrice; updateTopAIScore(); toast("おすすめ価格を反映しました");}else toast("先に価格提案を実行してください");};
 ["soldPrice","soldShipping","soldFeeRate"].forEach(id=>$(id).addEventListener("input",updateSellPreview));$("confirmSellBtn").addEventListener("click",confirmSell);
 const quickEditSave=document.getElementById("quickEditSaveBtn"); if(quickEditSave) quickEditSave.addEventListener("click",saveQuickEdit);
 $("themeToggle").onclick=()=>$("themePanel").classList.toggle("hidden");$("themePanel").querySelectorAll("button").forEach(b=>b.onclick=()=>{applyTheme(b.dataset.theme);$("themePanel").classList.add("hidden");});$("themeSelect").onchange=e=>applyTheme(e.target.value);
 if("serviceWorker"in navigator){navigator.serviceWorker.register(new URL("./sw.js", location.href)).catch(console.error);}
 
  ["listingPrice","planPrice","itemCost","cost","title","description"].forEach(id=>{
    const input=document.getElementById(id);
    if(input) input.addEventListener("input", updateTopAIScore);
  });

 if(!localStorage.getItem("furima_first_guide")){setTimeout(()=>toast("まずは即返信・価格提案から使えます"),600);localStorage.setItem("furima_first_guide","1");}
}
window.addEventListener("beforeinstallprompt",e=>{e.preventDefault();deferredPrompt=e;$("installBtn").hidden=false;});
document.addEventListener("DOMContentLoaded",init);
$("installBtn")?.addEventListener?.("click",async()=>{if(!deferredPrompt)return;deferredPrompt.prompt();deferredPrompt=null;$("installBtn").hidden=true;});


/* 全部入り版：初回チュートリアル・サンプルデータ・インストール誘導UI */
(function(){
  const SAMPLE_KEY = "furimaUltimateTutorialDone";
  const SAMPLE_DATA_KEY = "furimaUltimateSampleLoaded";
  let deferredInstallPrompt = null;

  function $(id){ return document.getElementById(id); }
  function safeClick(id){ const el=$(id); if(el) el.click(); }
  function toast(msg){
    const el = $("toast");
    if(el){ el.textContent = msg; el.hidden = false; setTimeout(()=>{el.hidden=true}, 2200); }
    else alert(msg);
  }

  window.addEventListener("beforeinstallprompt", function(e){
    e.preventDefault();
    deferredInstallPrompt = e;
    const guide = $("installGuide");
    const btn = $("installBtn");
    if(guide && !localStorage.getItem("furimaInstallGuideClosed")) guide.classList.remove("hidden");
    if(btn) btn.hidden = false;
  });

  async function runInstallPrompt(){
    if(!deferredInstallPrompt){
      toast("ブラウザのメニューから「ホーム画面に追加」を選んでください");
      return;
    }
    deferredInstallPrompt.prompt();
    try { await deferredInstallPrompt.userChoice; } catch(e) {}
    deferredInstallPrompt = null;
    const guide = $("installGuide");
    if(guide) guide.classList.add("hidden");
  }

  function makeSampleItems(){
    const now = new Date();
    const d = (offsetDays, hour) => {
      const x = new Date(now);
      x.setDate(x.getDate() - offsetDays);
      x.setHours(hour, 30, 0, 0);
      return x.toISOString();
    };
    return [
      {
        id: "sample_" + Date.now() + "_1",
        platform:"メルカリ",
        category:"レディース・メンズ（ファッション）",
        condition:"目立った傷や汚れなし",
        title:"サンプル商品 A",
        description:"動作確認用のサンプル商品です。実在の商品名や個人情報は含めていません。",
        listingPrice:2980,
        itemCost:900,
        memo:"サンプルデータ：説明文・価格・利益計算の確認用",
        status:"売却済み",
        soldPrice:2980,
        soldShipping:450,
        soldFeeRate:10,
        soldAt:d(2,21),
        createdAt:d(5,20),
        images:[]
      },
      {
        id: "sample_" + Date.now() + "_2",
        platform:"Yahoo!フリマ",
        category:"スマホ・家電・カメラ",
        condition:"やや傷や汚れあり",
        title:"サンプル家電 B",
        description:"写真20枚登録・カテゴリ分析を確認するための架空サンプルです。",
        listingPrice:4200,
        itemCost:1800,
        memo:"サンプルデータ：カテゴリランキング確認用",
        status:"出品中",
        createdAt:d(1,12),
        images:[]
      },
      {
        id: "sample_" + Date.now() + "_3",
        platform:"ラクマ",
        category:"ゲーム・おもちゃ",
        condition:"未使用に近い",
        title:"サンプルホビー C",
        description:"利益率ランキングと売れる時間帯分析の確認用データです。",
        listingPrice:1800,
        itemCost:300,
        memo:"サンプルデータ：利益率確認用",
        status:"売却済み",
        soldPrice:1800,
        soldShipping:210,
        soldFeeRate:6,
        soldAt:d(8,22),
        createdAt:d(10,19),
        images:[]
      }
    ];
  }

  function findStorageKey(){
    const candidates = ["furimaItems","items","appItems","furima_ai_items","furimaUltimateItems"];
    for(const k of candidates){
      try{
        const v = JSON.parse(localStorage.getItem(k) || "null");
        if(Array.isArray(v)) return k;
      }catch(e){}
    }
    for(let i=0;i<localStorage.length;i++){
      const k = localStorage.key(i);
      try{
        const v = JSON.parse(localStorage.getItem(k) || "null");
        if(Array.isArray(v) && v.length && typeof v[0] === "object" && ("title" in v[0] || "name" in v[0])) return k;
      }catch(e){}
    }
    return "furimaItems";
  }

  function loadSampleData(){
    if(localStorage.getItem(SAMPLE_DATA_KEY)) return;
    const key = findStorageKey();
    let current = [];
    try{ current = JSON.parse(localStorage.getItem(key) || "[]"); }catch(e){ current = []; }
    if(!Array.isArray(current)) current = [];
    const samples = makeSampleItems();
    localStorage.setItem(key, JSON.stringify(samples.concat(current)));
    localStorage.setItem(SAMPLE_DATA_KEY, "1");
  }

  function showTutorialIfNeeded(){
    const dialog = $("tutorialDialog");
    if(!dialog || localStorage.getItem(SAMPLE_KEY)) return;
    setTimeout(() => {
      try { dialog.showModal(); } catch(e) {}
    }, 450);
  }

  document.addEventListener("DOMContentLoaded", function(){
    const installGuideBtn = $("installGuideBtn");
    const installBtn = $("installBtn");
    const installGuideClose = $("installGuideClose");
    const startTutorialBtn = $("startTutorialBtn");
    const skipTutorialBtn = $("skipTutorialBtn");

    if(installGuideBtn) installGuideBtn.addEventListener("click", runInstallPrompt);
    if(installBtn) installBtn.addEventListener("click", runInstallPrompt);
    if(installGuideClose) installGuideClose.addEventListener("click", function(){
      localStorage.setItem("furimaInstallGuideClosed","1");
      const guide = $("installGuide");
      if(guide) guide.classList.add("hidden");
    });

    if(startTutorialBtn) startTutorialBtn.addEventListener("click", function(){
      const check = $("loadSampleDataCheck");
      localStorage.setItem(SAMPLE_KEY, "1");
      if(check && check.checked){
        loadSampleData();
        toast("サンプルデータを追加しました");
        setTimeout(()=>location.reload(), 500);
      }
    });

    if(skipTutorialBtn) skipTutorialBtn.addEventListener("click", function(){
      localStorage.setItem(SAMPLE_KEY, "1");
    });

    showTutorialIfNeeded();
  });
})();


/* スマホ向け：スクショ選択・クリップボード画像読み込み・PC貼り付け対応 */
(function(){
  function $(id){ return document.getElementById(id); }

  function showToast(msg){
    const toast = $("toast");
    if(toast){
      toast.textContent = msg;
      toast.hidden = false;
      setTimeout(()=>toast.hidden = true, 2400);
    }else{
      alert(msg);
    }
  }

  function setScreenshotPreview(dataUrl){
    const preview = $("screenshotPreview");
    if(!preview) return;
    preview.innerHTML = '<img src="' + dataUrl + '" alt="スクリーンショット">';
    preview.dataset.image = dataUrl;
    preview.classList.remove("empty-shot", "is-error");
    preview.classList.add("is-ready");
    showToast("スクショを読み込みました");
  }

  function readImageFile(file){
    if(!file || !file.type || !file.type.startsWith("image/")){
      showToast("画像ファイルを選んでください");
      return;
    }
    const reader = new FileReader();
    reader.onload = function(e){
      setScreenshotPreview(e.target.result);
    };
    reader.readAsDataURL(file);
  }

  document.addEventListener("DOMContentLoaded", function(){
    const screenshotInput = $("screenshotInput");
    const readClipboardBtn = $("readClipboardImageBtn");
    const addBtn = $("addScreenshotToPhotosBtn");
    const dropZone = $("screenshotDropZone");

    // スマホで一番安定：スクショ画像を選ぶ
    if(screenshotInput && !screenshotInput.dataset.mobileBound){
      screenshotInput.dataset.mobileBound = "1";
      screenshotInput.addEventListener("change", function(){
        const file = screenshotInput.files && screenshotInput.files[0];
        readImageFile(file);
      });
    }

    // Android Chromeなど：ユーザー操作後ならクリップボード画像を読める場合がある
    if(readClipboardBtn && !readClipboardBtn.dataset.mobileBound){
      readClipboardBtn.dataset.mobileBound = "1";
      readClipboardBtn.addEventListener("click", async function(){
        try{
          if(!navigator.clipboard || !navigator.clipboard.read){
            showToast("このスマホではクリップボード画像読み込みに未対応です");
            return;
          }
          const items = await navigator.clipboard.read();
          for(const item of items){
            const imageType = item.types.find(type => type.startsWith("image/"));
            if(imageType){
              const blob = await item.getType(imageType);
              readImageFile(new File([blob], "clipboard.png", {type:imageType}));
              return;
            }
          }
          showToast("クリップボードに画像が見つかりません");
        }catch(err){
          console.warn(err);
          showToast("読み込みできません。スクショを選ぶボタンを使ってください");
        }
      });
    }

    // PC / 一部ブラウザ：Ctrl+V / 貼り付け
    document.addEventListener("paste", function(e){
      const items = e.clipboardData && e.clipboardData.items;
      if(!items) return;
      for(let i=0;i<items.length;i++){
        const item = items[i];
        if(item.type && item.type.startsWith("image/")){
          const file = item.getAsFile();
          readImageFile(file);
          e.preventDefault();
          return;
        }
      }
    });

    // PC：ドラッグ＆ドロップ
    if(dropZone && !dropZone.dataset.dropBound){
      dropZone.dataset.dropBound = "1";
      ["dragenter","dragover"].forEach(ev=>{
        dropZone.addEventListener(ev, function(e){
          e.preventDefault();
          dropZone.classList.add("dragover");
        });
      });
      ["dragleave","drop"].forEach(ev=>{
        dropZone.addEventListener(ev, function(e){
          e.preventDefault();
          dropZone.classList.remove("dragover");
        });
      });
      dropZone.addEventListener("drop", function(e){
        const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        readImageFile(file);
      });
    }

    // スクショを商品写真へ追加
    if(addBtn && !addBtn.dataset.mobileBound){
      addBtn.dataset.mobileBound = "1";
      addBtn.addEventListener("click", function(){
        const preview = $("screenshotPreview");
        const data = preview && preview.dataset.image;
        if(!data){
          showToast("先にスクショを読み込んでください");
          return;
        }

        // 既存アプリ側の写真配列がある場合はそこへ追加を試す
        try{
          if(Array.isArray(window.selectedImages)){
            if(window.selectedImages.length >= 20){
              showToast("写真は最大20枚までです");
              return;
            }
            window.selectedImages.push(data);
            if(typeof window.renderImagePreview === "function"){
              window.renderImagePreview();
              showToast("商品写真に追加しました");
              return;
            }
          }
        }catch(e){}

        // 既存配列が見つからない場合でも、見た目上は追加
        const imagePreview = $("imagePreview");
        const imageCount = $("imageCount");
        if(imagePreview){
          const count = imagePreview.querySelectorAll("img").length;
          if(count >= 20){
            showToast("写真は最大20枚までです");
            return;
          }
          const box = document.createElement("div");
          box.className = "image-box";
          box.innerHTML = '<img src="' + data + '" alt="商品写真">';
          imagePreview.appendChild(box);
          if(imageCount) imageCount.textContent = (count + 1) + " / 20枚";
          showToast("商品写真に追加しました");
        }
      });
    }
  });
})();


/* 統合版：スクショ固定表示＋コピペ自動整形＋候補反映 */
(function(){
  function $(id){ return document.getElementById(id); }
  function yen(n){ return (Number(n)||0).toLocaleString("ja-JP") + "円"; }

  function showToast(msg){
    const toast = $("toast");
    if(toast){
      toast.textContent = msg;
      toast.hidden = false;
      setTimeout(()=>toast.hidden = true, 2300);
    }else{
      alert(msg);
    }
  }

  function setValue(id, value){
    const el = $(id);
    if(!el) return;
    el.value = value;
    el.dispatchEvent(new Event("input", {bubbles:true}));
    el.dispatchEvent(new Event("change", {bubbles:true}));
  }

  function getTextLines(raw){
    return String(raw||"")
      .replace(/\r/g,"\n")
      .split("\n")
      .map(s=>s.trim())
      .filter(Boolean);
  }

  function extractPrice(text){
    const nums = String(text||"").match(/(?:¥|￥)?\s*([0-9０-９][0-9０-９,，.]*)\s*円?/g) || [];
    const values = nums.map(s => Number(
      s.replace(/[^\d０-９]/g,"")
       .replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0)-0xFEE0))
    )).filter(n => n > 0 && n < 10000000);
    if(!values.length) return "";
    values.sort((a,b)=>b-a);
    return values[0];
  }

  function guessTitle(lines){
    if(!lines.length) return "サンプル商品";
    const bad = /(送料|税込|円|値下げ|コメント|発送|購入|カテゴリ|商品の状態|説明|ブランド|サイズ|いいね|閲覧)/;
    const hit = lines.find(l => l.length >= 4 && l.length <= 48 && !bad.test(l));
    return hit || lines[0].slice(0,48);
  }

  function cleanDescription(lines, title){
    const body = lines
      .filter(l => l !== title)
      .filter(l => !/^\d{2,}$/.test(l))
      .slice(0,12)
      .join("\n");
    const base = body || "スクショを確認しながら、商品の状態・付属品・注意点を追記してください。";
    return `${base}

【状態】
目立つダメージがある場合は、写真と本文で必ずご確認ください。

【発送】
丁寧に梱包して発送します。`;
  }

  function titleCandidates(title){
    const base = title.replace(/[【】\[\]]/g,"").trim() || "サンプル商品";
    return [
      `【即購入OK】${base}`,
      `${base} 状態良好`,
      `${base} 早い者勝ち`
    ].map(s => s.slice(0, 60));
  }

  function priceCandidates(price){
    const p = Number(price)||0;
    if(!p) return [];
    return [
      {label:"強気", value: Math.ceil(p*1.12/10)*10},
      {label:"標準", value: Math.ceil(p/10)*10},
      {label:"早売り", value: Math.max(300, Math.floor(p*0.88/10)*10)}
    ];
  }

  function setScreenshotPreview(dataUrl){
    const preview = $("screenshotPreview");
    if(!preview) return;
    preview.innerHTML = '<img src="' + dataUrl + '" alt="スクリーンショット">';
    preview.dataset.image = dataUrl;
    preview.classList.remove("empty-shot", "is-error");
    preview.classList.add("is-ready");
    showToast("スクショを固定表示しました");
  }

  function readImageFile(file){
    if(!file || !file.type || !file.type.startsWith("image/")){
      showToast("画像ファイルを選んでください");
      return;
    }
    const reader = new FileReader();
    reader.onload = function(e){ setScreenshotPreview(e.target.result); };
    reader.readAsDataURL(file);
  }

  function runIntegratedAssist(){
    const raw = $("pasteTextInput") ? $("pasteTextInput").value : "";
    if(!raw.trim()){
      showToast("先に商品ページやメモを貼り付けてください");
      return;
    }

    const lines = getTextLines(raw);
    const title = guessTitle(lines);
    const price = extractPrice(raw);
    const desc = cleanDescription(lines, title);

    setValue("title", title);
    setValue("description", desc);
    if(price) setValue("listingPrice", price);

    const candidatesBox = $("assistCandidates");
    const titleBox = $("assistTitleCandidates");
    const priceBox = $("assistPriceCandidates");
    const descBox = $("assistDescPreview");

    if(candidatesBox) candidatesBox.classList.remove("hidden");

    if(titleBox){
      titleBox.innerHTML = "";
      titleCandidates(title).forEach(t => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.textContent = t;
        btn.addEventListener("click", () => {
          setValue("title", t);
          showToast("タイトルに反映しました");
        });
        titleBox.appendChild(btn);
      });
    }

    if(priceBox){
      priceBox.innerHTML = "";
      const pcs = priceCandidates(price);
      if(!pcs.length){
        priceBox.innerHTML = '<p class="note">価格が見つかりません。手入力してください。</p>';
      }else{
        pcs.forEach(p => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.innerHTML = `${p.label}<br><strong>${yen(p.value)}</strong>`;
          btn.addEventListener("click", () => {
            setValue("listingPrice", p.value);
            showToast("価格に反映しました");
          });
          priceBox.appendChild(btn);
        });
      }
    }

    if(descBox){
      descBox.textContent = desc;
    }

    showToast("自動整形しました");
  }

  document.addEventListener("DOMContentLoaded", function(){
    const screenshotInput = $("screenshotInput");
    const readClipboardBtn = $("readClipboardImageBtn");
    const pasteAiBtn = $("pasteAiBtn");
    const addBtn = $("addScreenshotToPhotosBtn");

    if(screenshotInput && !screenshotInput.dataset.integratedBound){
      screenshotInput.dataset.integratedBound = "1";
      screenshotInput.addEventListener("change", function(){
        const file = screenshotInput.files && screenshotInput.files[0];
        readImageFile(file);
      });
    }

    if(readClipboardBtn && !readClipboardBtn.dataset.integratedBound){
      readClipboardBtn.dataset.integratedBound = "1";
      readClipboardBtn.addEventListener("click", async function(){
        try{
          if(!navigator.clipboard || !navigator.clipboard.read){
            showToast("この端末では未対応です。スクショ取り込みを使ってください");
            return;
          }
          const items = await navigator.clipboard.read();
          for(const item of items){
            const type = item.types.find(t => t.startsWith("image/"));
            if(type){
              const blob = await item.getType(type);
              readImageFile(new File([blob], "clipboard.png", {type}));
              return;
            }
          }
          showToast("クリップボードに画像が見つかりません");
        }catch(e){
          showToast("読み込みできません。スクショ取り込みを使ってください");
        }
      });
    }

    if(pasteAiBtn && !pasteAiBtn.dataset.integratedBound){
      pasteAiBtn.dataset.integratedBound = "1";
      pasteAiBtn.addEventListener("click", function(e){
        e.preventDefault();
        runIntegratedAssist();
      });
    }

    // PC向け：貼り付け画像も固定表示
    document.addEventListener("paste", function(e){
      const items = e.clipboardData && e.clipboardData.items;
      if(!items) return;
      for(let i=0;i<items.length;i++){
        const item = items[i];
        if(item.type && item.type.startsWith("image/")){
          readImageFile(item.getAsFile());
          e.preventDefault();
          return;
        }
      }
    });

    if(addBtn && !addBtn.dataset.integratedBound){
      addBtn.dataset.integratedBound = "1";
      addBtn.addEventListener("click", function(){
        const preview = $("screenshotPreview");
        const data = preview && preview.dataset.image;
        if(!data){
          showToast("先にスクショを取り込んでください");
          return;
        }

        const imagePreview = $("imagePreview");
        const imageCount = $("imageCount");
        if(imagePreview){
          const count = imagePreview.querySelectorAll("img").length;
          if(count >= 20){
            showToast("写真は最大20枚までです");
            return;
          }
          const box = document.createElement("div");
          box.className = "image-box";
          box.innerHTML = '<img src="' + data + '" alt="商品写真">';
          imagePreview.appendChild(box);
          if(imageCount) imageCount.textContent = (count + 1) + " / 20枚";
          showToast("商品写真に追加しました");
        }
      });
    }
  });
})();

// ===============================
// UI絶対維持・安全拡張コード
// ===============================

document.addEventListener('DOMContentLoaded', () => {

  // -----------------------------
  // 🎯 目標利益 → 価格表示に追加
  // -----------------------------
  const btn = document.getElementById('priceSuggestBtn');
  const result = document.getElementById('priceResult');

  if (btn && result) {
    btn.addEventListener('click', () => {
      setTimeout(() => {
        try {
          const cost = Number(document.getElementById('cost')?.value || 0);
          const shipping = Number(document.getElementById('shipping')?.value || 0);
          const feeRate = Number(document.getElementById('feeRate')?.value || 10);

          const target = 3000;
          const fee = feeRate / 100;

          if (!cost && !shipping) return;

          const price = Math.ceil((target + cost + shipping) / (1 - fee));

          if (!result.textContent.includes('目標利益')) {
            result.textContent += `\n🎯 目標利益${target}円 → ${price}円`;
          }
        } catch (e) {}
      }, 0);
    });
  }

  // -----------------------------
  // ⏳ 値下げチャンス表示（安全版）
  // -----------------------------
  const observer = new MutationObserver(() => {
    const cards = document.querySelectorAll('.item-card');

    cards.forEach(card => {
      if (card.dataset.checked) return;

      const head = card.querySelector('.item-head');
      if (!head) return;

      const text = card.textContent;

      if (text.includes('出品中')) {
        const badge = document.createElement('span');
        badge.className = 'badge';
        badge.textContent = '⏳ 値下げチャンス';

        head.appendChild(badge);
      }

      card.dataset.checked = '1';
    });
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true
  });

});
