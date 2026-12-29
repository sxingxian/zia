import { colors } from '@zia/shared';

const vars = (c: Record<string, string>) => Object.entries(c).map(([k, v]) => `--${k}:${v}`).join(';');

export const css = `
${[400, 600, 700].map((w) => `@font-face{font-family:"Plus Jakarta Sans";font-weight:${w};font-display:swap;src:url(/admin/files/${w}.woff2) format("woff2")}`).join('\n')}
:root{color-scheme:light dark;${vars(colors.light)};--good:#E3F2EE;--wait:#8A4B00;--waitBg:#FFF0DC;--bad:#B3232A;--badBg:#FDE9E9}
@media (prefers-color-scheme:dark){:root{${vars(colors.dark)};--good:#16332F;--wait:#FFB86B;--waitBg:#33261A;--bad:#FF9A9C;--badBg:#3A1C24}}
*{box-sizing:border-box;margin:0}
body{font:400 15px/1.5 "Plus Jakarta Sans",system-ui,sans-serif;background:var(--bg);color:var(--ink);min-height:100vh;display:flex}
a{color:var(--accentText);font-weight:600}
:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.side{width:224px;flex:none;background:var(--card);border-right:1px solid var(--line);padding:24px 14px;display:flex;flex-direction:column;gap:4px}
.brand{display:flex;align-items:center;gap:9px;font-size:20px;font-weight:700;padding:0 8px 18px}
.brand img{height:30px}
.brand span{font-size:12px;font-weight:600;border:1px solid var(--line);border-radius:99px;padding:2px 10px;color:var(--mute)}
nav{display:flex;flex-direction:column;gap:4px;flex:1}
nav a{padding:11px 14px;border-radius:12px;color:var(--mute);text-decoration:none;min-height:44px}
nav a[aria-current]{background:var(--accent);color:var(--accentInk)}
.who{font-size:13px;color:var(--mute);padding:0 8px;overflow-wrap:anywhere}
main{flex:1;min-width:0;max-width:1100px;padding:30px 34px}
h1{font-size:30px;line-height:1.2;letter-spacing:-.6px}
h2{font-size:17px;margin-top:28px}
.sub,.note{color:var(--mute)}
.sub{margin-top:6px}
.note{font-size:13.5px}
.card{background:var(--card);border:1px solid var(--line);border-radius:20px;margin-top:20px;padding:0 22px;list-style:none}
.key{display:flex;align-items:center;gap:16px;padding:17px 0}
.card>*+*{border-top:1px solid var(--line)}
.key>div{flex:1;min-width:0}
.key h2{font-size:15.5px;margin:0}
.in1{padding-left:26px}
.in2{padding-left:52px}
.in1 h2,.in2 h2{font-size:14.5px;font-weight:600}
.place{padding-top:13px;padding-bottom:13px}
.switch{display:block;flex:none;width:52px;height:44px;border:0;padding:0;cursor:pointer;background:none;position:relative}
.switch::before{content:"";position:absolute;left:2px;top:8px;width:48px;height:28px;border-radius:99px;background:var(--mute)}
.switch::after{content:"";position:absolute;left:5px;top:11px;width:22px;height:22px;border-radius:50%;background:#fff}
.switch.on::before{background:var(--accent)}
.switch.on::after{left:25px}
@media (forced-colors:active){.switch::before{border:2px solid ButtonText}.switch::after{background:ButtonText}}
fieldset{border:0;padding:0;margin-top:22px}
legend{font-weight:600;font-size:13.5px}
.choice{display:flex;align-items:center;gap:12px;min-height:44px;margin:0;font-weight:400;font-size:15px}
.choice input{width:20px;height:20px;flex:none;margin:0;accent-color:var(--accent)}
.pill{font-size:12.5px;font-weight:600;border-radius:99px;padding:4px 12px;white-space:nowrap;border:1px solid transparent}
.works{background:var(--good);color:var(--accentText)}
.missing{background:var(--waitBg);color:var(--wait)}
.refused{background:var(--badBg);color:var(--bad)}
.optional{border-color:var(--line);color:var(--mute)}
.button{font:700 14.5px/20px "Plus Jakarta Sans",system-ui,sans-serif;border-radius:99px;padding:12px 20px;min-width:104px;text-align:center;border:1px solid var(--line);background:var(--card);color:var(--ink);text-decoration:none;cursor:pointer}
.main{background:var(--accent);border-color:var(--accent);color:var(--accentInk)}
.log{display:flex;gap:4px 18px;padding:12px 0;font-size:13.5px;color:var(--mute);flex-wrap:wrap}
.log time{width:130px}
.log b{flex:1;color:var(--ink);font-weight:600;min-width:200px}
.log span{overflow-wrap:anywhere}
.box{border-radius:14px;padding:14px 16px;margin-top:18px;font-size:13.5px;background:var(--bg);color:var(--mute)}
.box.refused{background:var(--badBg);color:var(--bad)}
.box.works{background:var(--good);color:var(--accentText)}
.box b{display:block;font-size:14px}
.over{position:fixed;inset:0;background:rgba(12,13,22,.5);display:grid;place-items:center;padding:20px;overflow:auto}
.dialog{background:var(--card);border-radius:26px;padding:28px;width:100%;max-width:480px}
.dialog h1{font-size:23px}
label{display:block;font-weight:600;font-size:13.5px;margin:18px 0 8px}
input,textarea{width:100%;font:400 16px/24px "Plus Jakarta Sans",system-ui,sans-serif;color:var(--ink);background:var(--bg);border:1.5px solid var(--accent);border-radius:14px;padding:13px 16px}
textarea{display:block;resize:vertical}
.secret{-webkit-text-security:disc}
.two{display:flex;gap:10px;margin-top:22px}
.two>*{flex:1}
h2 .pill{vertical-align:2px;margin-left:4px}
.top{display:flex;align-items:center;justify-content:space-between;gap:14px 20px;flex-wrap:wrap}
.top h2{margin:0}
.find{display:flex;gap:10px;flex:0 1 380px}
.find input{padding:9px 16px;border-color:var(--line);background:var(--card);border-radius:99px;min-width:0}
.find .button{min-width:0}
.pad{padding:20px 22px}
.pad>h2{margin:0}
.flat{padding-top:8px;padding-bottom:8px}
.card.pad>*+*{border:0}
.tiles{list-style:none;padding:0;margin-top:20px;display:grid;grid-template-columns:repeat(5,1fr);gap:14px}
.tiles li{background:var(--card);border:1px solid var(--line);border-radius:20px}
.tiles span,.tiles b,.tiles small{display:block}
.tiles li:not(:has(a)),.tiles a{padding:18px 20px}
.tiles a{display:block;color:inherit;font-weight:400;text-decoration:none;border-radius:20px}
.tiles span{font-size:13.5px;color:var(--mute)}
.tiles a:hover{background:var(--bg)}
.tiles b{font-size:32px;line-height:1.25;letter-spacing:-.8px;font-variant-numeric:tabular-nums}
.tiles small{font-size:13px;color:var(--mute)}
.tiles .waits{color:var(--wait);font-weight:600}
.bars{list-style:none;padding:0;margin-top:16px;display:grid;grid-template-columns:repeat(14,1fr);gap:clamp(4px,1.4vw,16px);text-align:center;font-size:12.5px;color:var(--mute);font-variant-numeric:tabular-nums}
.bars span{display:block;height:20px;font-weight:600;color:var(--ink)}
.bars svg{display:block;width:100%;max-width:44px;height:120px;margin:0 auto 6px;border-radius:6px 6px 0 0;fill:var(--accent)}
.hear,.bars .hear{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
table{width:100%;border-collapse:collapse;margin-top:8px;font-size:14.5px;text-align:left}
th,td{padding:12px 12px 12px 0;border-top:1px solid var(--line);overflow-wrap:anywhere;font-weight:400}
thead th{border:0;font-size:13px;color:var(--mute);white-space:nowrap}
tbody th{font-weight:600}
td{color:var(--mute)}
.flat thead th{padding-bottom:8px}
.only{display:none}
.foot{margin-top:16px}
.turn{display:flex;flex-direction:row;gap:10px;margin-top:18px}
.turn .button{color:var(--ink);padding:12px 20px}
.report .top{align-items:flex-start;flex-wrap:nowrap}
blockquote{margin-top:14px;padding:14px 16px;border-radius:14px;background:var(--bg);white-space:pre-wrap;overflow-wrap:anywhere;max-height:340px;overflow:auto}
summary{cursor:pointer;font-weight:600;color:var(--accentText);padding:12px 0 0;min-height:44px}
details img,.paper{display:block;width:100%;max-width:420px;border-radius:14px}
.paper{background:#FFF1A8;fill:none;stroke-width:13;stroke-linecap:round;stroke-linejoin:round}
.empty{text-align:center;padding:44px 22px}
.choice small{display:block;font-size:13px;color:var(--mute);line-height:1.4}
.choice:has(small){align-items:flex-start;padding:11px 0}
.write{max-width:820px}
.write textarea{font-size:15px;border-color:var(--line);background:var(--card);min-height:60vh}
.write .two{position:sticky;bottom:0;background:var(--bg);padding:12px 0;margin-top:10px}
.write code{font:600 13px ui-monospace,monospace;color:var(--ink)}
.write .box:not(.refused){background:var(--card);border:1px solid var(--line)}
.write summary{padding:0;min-height:0}
.write .box ul{margin-top:8px}
.write .box li{margin-left:18px}
input+.note,textarea+.note{margin-top:8px}
.pad>label:first-of-type{margin-top:0}
.turn .main{color:var(--accentInk)}
input[type=date]{max-width:220px}
.diff{padding:12px 0;overflow-wrap:anywhere}
ins{background:var(--good);color:var(--accentText);text-decoration:none;border-radius:4px;font-weight:600}
del{background:var(--badBg);color:var(--bad);border-radius:4px}
.prose{max-width:68ch;overflow-wrap:anywhere}
.prose .draft{padding:12px 16px;border-radius:14px;background:var(--waitBg);color:var(--wait);margin-bottom:18px}
.prose .lead{font-size:17px;margin-top:14px}
.prose .mute{color:var(--mute)}
.prose>h2{font-size:19px;margin-top:28px}
.prose h3{margin-top:18px}
.prose p{margin-top:8px}
.prose ul{padding-left:20px}
.prose li{margin-top:7px}
@media (max-width:1000px){.tiles{grid-template-columns:1fr 1fr}.tiles li:last-child:nth-child(odd){grid-column:1/-1}}
@media (max-width:760px){
  body{display:block}
  .side{width:auto;border:0;background:none;padding:22px 18px 0}
  .brand{padding:0 0 12px}
  nav{flex-direction:row;flex-wrap:wrap}
  .find{flex:1 1 100%}
  .tiles{gap:10px}
  .tiles li:not(:has(a)),.tiles a{padding:14px 16px}
  .tiles b{font-size:27px}
  .bars li:nth-child(odd) small{visibility:hidden}
  .card.pad{padding:16px}
  .card.flat{padding-top:0;padding-bottom:0}
  thead{display:none}
  tr{display:grid;grid-template-columns:1fr auto;gap:0 12px;border-top:1px solid var(--line);padding:12px 0}
  tr:first-child{border:0}
  tr>*{border:0;padding:1px 0}
  tr>:nth-child(2n+3){text-align:right}
  tr>:nth-child(4){grid-area:1/2;justify-self:end}
  tr>:nth-child(2){grid-area:2/1}
  tr>:nth-child(3){grid-area:3/1;text-align:left}
  tr>:nth-child(5){grid-area:2/2}
  .only{display:inline}
  .report{display:flex;flex-direction:column}
  .report .top{display:contents}
  .report .button{order:1;margin-top:16px}
  .key form{width:100%}
  .who{display:none}
  main{padding:18px}
  .card{padding:0 16px}
  .key{flex-wrap:wrap;gap:8px 12px}
  .key .button{width:100%}
  .place{display:grid;grid-template-columns:1fr auto;gap:6px 12px}
  .place .pill{grid-area:2/1;justify-self:start}
  .place>:last-child{grid-area:1/2/span 2}
  .in1{padding-left:12px}
  .in2{padding-left:24px}
  .behind{display:none}
  .over{position:static;background:none;padding:0;display:block}
  .dialog{background:none;padding:18px;max-width:none}
  .dialog .box:not(.refused){background:var(--card)}
  .dialog input,.dialog textarea{background:var(--card)}
}
`;
