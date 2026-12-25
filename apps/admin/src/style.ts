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
input{width:100%;font:400 16px/24px "Plus Jakarta Sans",system-ui,sans-serif;color:var(--ink);background:var(--bg);border:1.5px solid var(--accent);border-radius:14px;padding:13px 16px}
.two{display:flex;gap:10px;margin-top:22px}
.two>*{flex:1}
@media (max-width:760px){
  body{display:block}
  .side{width:auto;border:0;background:none;padding:22px 18px 0}
  .brand{padding:0 0 12px}
  nav{flex-direction:row}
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
  .dialog input{background:var(--card)}
}
`;
