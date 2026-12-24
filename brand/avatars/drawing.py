# Original fun profile-picture sets (no human faces). 100x100 viewBox each.
BG={'M':('#FFD3E6','#FF7EB6'),'D':('#D6E5FF','#6EA8FF'),'A':('#FFE7B0','#FFC24D'),'L':('#E6DBFF','#B48CFF'),'G':('#D3F3DC','#7BD88F')}
INK='#1E1B26'
def wrap(k,body,uid):
    a,b=BG[k]
    return f'''<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="g{uid}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="{a}"/><stop offset="1" stop-color="{b}"/></linearGradient><clipPath id="c{uid}"><circle cx="50" cy="50" r="50"/></clipPath></defs><g clip-path="url(#c{uid})"><rect width="100" height="100" fill="url(#g{uid})"/><circle cx="22" cy="18" r="26" fill="#fff" opacity=".22"/>{body}</g></svg>'''
def eyes(y=52,dx=11,r=3.6,cx=50):
    return ''.join(f'<circle cx="{cx+s*dx}" cy="{y}" r="{r}" fill="{INK}"/><circle cx="{cx+s*dx+1.2}" cy="{y-1.3}" r="1.1" fill="#fff"/>' for s in (-1,1))
# ---------- Set A: animal pals ----------
def bunny():  # Mum
    return f'''<g transform="translate(0,6)"><ellipse cx="37" cy="26" rx="8" ry="24" fill="#fff" transform="rotate(-12 37 26)"/><ellipse cx="37" cy="27" rx="4" ry="17" fill="#FFB3CF" transform="rotate(-12 37 27)"/>
<ellipse cx="63" cy="26" rx="8" ry="24" fill="#fff" transform="rotate(12 63 26)"/><ellipse cx="63" cy="27" rx="4" ry="17" fill="#FFB3CF" transform="rotate(12 63 27)"/>
<ellipse cx="50" cy="64" rx="30" ry="27" fill="#fff"/>{eyes(60,12)}<ellipse cx="50" cy="69" rx="3.6" ry="2.6" fill="#FF6FA5"/><path d="M50 71.5v3M44 75q6 4 12 0" stroke="{INK}" stroke-width="2" fill="none" stroke-linecap="round"/>
<circle cx="33" cy="70" r="4.5" fill="#FF9CC2" opacity=".55"/><circle cx="67" cy="70" r="4.5" fill="#FF9CC2" opacity=".55"/></g>'''
def bear():  # Dad
    c='#A0704C';m='#E8C9A6'
    return f'''<g transform="translate(0,6)"><circle cx="27" cy="34" r="11" fill="{c}"/><circle cx="27" cy="34" r="5.5" fill="{m}"/><circle cx="73" cy="34" r="11" fill="{c}"/><circle cx="73" cy="34" r="5.5" fill="{m}"/>
<ellipse cx="50" cy="60" rx="31" ry="29" fill="{c}"/><ellipse cx="50" cy="70" rx="14" ry="11" fill="{m}"/>{eyes(55,13)}<ellipse cx="50" cy="65.5" rx="5" ry="3.6" fill="{INK}"/><path d="M45 72q5 4 10 0" stroke="{INK}" stroke-width="2" fill="none" stroke-linecap="round"/></g>'''
def fox():  # Aiden
    o='#FF8A3D'
    return f'''<g transform="translate(0,6)"><path d="M22 18 L42 40 L20 50Z" fill="{o}"/><path d="M26 27 L36 40 L24 44Z" fill="{INK}" opacity=".85"/><path d="M78 18 L58 40 L80 50Z" fill="{o}"/><path d="M74 27 L64 40 L76 44Z" fill="{INK}" opacity=".85"/>
<path d="M18 46 Q20 30 50 30 Q80 30 82 46 Q82 70 50 88 Q18 70 18 46Z" fill="{o}"/><path d="M18 50 Q34 56 50 70 Q66 56 82 50 Q80 72 50 88 Q20 72 18 50Z" fill="#fff"/>
{eyes(53,13)}<ellipse cx="50" cy="72" rx="4.5" ry="3.4" fill="{INK}"/></g>'''
def cat():  # Lena
    c='#5B5370'
    return f'''<g transform="translate(0,6)"><path d="M22 22 L40 36 L22 52Z" fill="{c}"/><path d="M78 22 L60 36 L78 52Z" fill="{c}"/><path d="M26 30 L35 37 L26 45Z" fill="#FFB3CF"/><path d="M74 30 L65 37 L74 45Z" fill="#FFB3CF"/>
<ellipse cx="50" cy="60" rx="31" ry="27" fill="{c}"/><ellipse cx="50" cy="70" rx="12" ry="8" fill="#ECE6F7"/>
{''.join(f'<ellipse cx="{50+s*12}" cy="56" rx="4.6" ry="5.6" fill="#C9F27A"/><ellipse cx="{50+s*12}" cy="56" rx="1.8" ry="4.6" fill="{INK}"/><circle cx="{50+s*12+1.5}" cy="54" r="1.1" fill="#fff"/>' for s in (-1,1))}
<path d="M47.5 66h5l-2.5 3z" fill="#FF8FB5"/><path d="M50 69v2M46 72.5q4 3 8 0" stroke="{INK}" stroke-width="1.8" fill="none" stroke-linecap="round"/>
<path d="M28 66h-12M28 70l-11 3M72 66h12M72 70l11 3" stroke="#ECE6F7" stroke-width="1.4" stroke-linecap="round"/>
<path d="M17 48 Q50 14 83 48" stroke="#2A2733" stroke-width="5" fill="none" stroke-linecap="round"/><rect x="11" y="46" width="11" height="18" rx="5" fill="#2A2733"/><rect x="78" y="46" width="11" height="18" rx="5" fill="#2A2733"/></g>'''
def owl():  # Grandpa
    c='#8C6A4F'
    return f'''<g transform="translate(0,6)"><path d="M24 30 L34 40 L22 44Z" fill="{c}"/><path d="M76 30 L66 40 L78 44Z" fill="{c}"/><ellipse cx="50" cy="62" rx="30" ry="30" fill="{c}"/><ellipse cx="50" cy="74" rx="18" ry="16" fill="#E9D7B8"/>
<path d="M42 72q4 3 8 0q4 3 8 0M42 80q4 3 8 0q4 3 8 0" stroke="#C9AF88" stroke-width="1.6" fill="none"/>
{''.join(f'<circle cx="{50+s*12}" cy="52" r="10" fill="#FFF8EA"/>' for s in (-1,1))}{eyes(52,12,4.2)}
<g fill="none" stroke="{INK}" stroke-width="2.4"><circle cx="38" cy="52" r="10.5"/><circle cx="62" cy="52" r="10.5"/><path d="M48.5 51q1.5-2 3 0"/></g><path d="M46 60 L54 60 L50 66Z" fill="#FFB547"/></g>'''
A={'M':bunny,'D':bear,'A':fox,'L':cat,'G':owl}
# ---------- Set B: hobby stickers ----------
def stk(inner): return f'<g filter="url(#sh)">{inner}</g>'
def flower():
    p=''.join(f'<ellipse cx="50" cy="32" rx="9" ry="15" fill="#fff" transform="rotate({a} 50 50)"/>' for a in range(0,360,45))
    return f'<g transform="translate(0,2)">{p}<circle cx="50" cy="50" r="11" fill="#FFC24D"/><circle cx="46" cy="46" r="3" fill="#fff" opacity=".6"/></g><path d="M50 64 Q48 82 52 100" stroke="#2E9E5B" stroke-width="5" fill="none"/><path d="M51 84 q12-12 22-6 q-10 10-22 6z" fill="#3DBA6E"/>'
def guitar():
    return '<g transform="rotate(-35 50 55)"><rect x="46" y="8" width="8" height="46" rx="2" fill="#6B4A33"/><rect x="43" y="4" width="14" height="10" rx="3" fill="#3A2A20"/><path d="M50 50c-14 0-20 8-17 18 2 6-6 8-6 16 0 10 10 14 23 14s23-4 23-14c0-8-8-10-6-16 3-10-3-18-17-18z" fill="#FF8A3D"/><circle cx="50" cy="72" r="6" fill="#3A2A20"/><rect x="42" y="86" width="16" height="4" rx="2" fill="#3A2A20"/><path d="M48 14v74M52 14v74" stroke="#F4EDE4" stroke-width=".8"/></g>'
def ball():
    return '''<g transform="translate(50 52)"><circle r="30" fill="#fff"/><path d="M0-11 L10.5-3.4 6.5 8.9 -6.5 8.9 -10.5-3.4Z" fill="#1E1B26"/>
<path d="M0-11V-25M10.5-3.4 L24-8M6.5 8.9 L15 21M-6.5 8.9 L-15 21M-10.5-3.4 L-24-8" stroke="#1E1B26" stroke-width="2"/><circle r="30" fill="none" stroke="#1E1B26" stroke-width="2"/><ellipse cx="-11" cy="-15" rx="8" ry="4" fill="#fff" opacity=".7" transform="rotate(-30)"/></g>'''
def headphones():
    return '<path d="M22 60 Q22 22 50 22 Q78 22 78 60" stroke="#2A2733" stroke-width="7" fill="none" stroke-linecap="round"/><rect x="14" y="52" width="18" height="28" rx="8" fill="#FF4FA0"/><rect x="68" y="52" width="18" height="28" rx="8" fill="#FF4FA0"/><rect x="20" y="56" width="6" height="20" rx="3" fill="#2A2733"/><rect x="74" y="56" width="6" height="20" rx="3" fill="#2A2733"/><path d="M44 44 v14 a4 4 0 1 1 -3 -3.8 V44 l14 -3 v13 a4 4 0 1 1 -3 -3.8 v-8z" fill="#fff"/>'
def kopi():
    return '<path d="M30 40 h40 l-5 40 a6 6 0 0 1 -6 5 h-18 a6 6 0 0 1 -6 -5z" fill="#fff"/><path d="M31.5 48 h37 l-1.2 10 h-34.6z" fill="#B5793F"/><path d="M69 48 q14 0 12 12 q-2 9 -14 9" stroke="#fff" stroke-width="5" fill="none"/><ellipse cx="50" cy="88" rx="26" ry="5" fill="#fff" opacity=".9"/><path d="M42 34 q-4-6 0-12 q4-6 0-12M52 34 q-4-6 0-12 q4-6 0-12M62 34 q-4-6 0-12" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round" opacity=".85"/>'
B={'M':flower,'D':guitar,'A':ball,'L':headphones,'G':kopi}
def svgs(setname):
    S=A if setname=='animals' else B;out={}
    for k,f in S.items():
        body=f()
        if setname=='stickers':
            body='<defs><filter id="sh" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="3" stdDeviation="2.5" flood-color="#000" flood-opacity=".22"/></filter></defs>'+stk(body)
        out[k]=wrap(k,body,setname+k)
    return out
if __name__=='__main__':
    import json;json.dump({s:svgs(s) for s in ('animals','stickers')},open('/home/claude/fun/sets.json','w'))
