// Every document is drawn here. All words and numbers come from data.json as plain text,
// so nothing that somebody types can run as a command.
#let d = json("/data.json")
#let ink = rgb("#06122e")
#let body-ink = rgb("#2c3a52")
#let quiet = rgb("#4a5a74")
#let line-ink = rgb("#dde5f0")
#let accent = rgb(d.color)
#let on-accent = rgb(d.onColor)
#let soft = rgb(d.softColor)
#let light = d.style == "light"
#let top-fill = if light { white } else { gradient.radial(rgb("#0a1f4d"), rgb("#050a18"), center: (12%, 110%), radius: 85%) }
#let top-ink = if light { ink } else { white }
#let top-quiet = if light { quiet } else { rgb("#c3cee0") }
#let mark-ink = if light { accent } else { rgb("#8db8ff") }
#let L = d.labels
#let has(key) = key in d and d.at(key) != none and d.at(key) != "" and d.at(key) != ()
#let head(size, weight: 600, fill: ink, it) = text(font: ("Patra Head", "Patra Text", "Patra Ext", "Patra Telugu", "Patra Hindi"), size: size, weight: weight, fill: fill, tracking: -0.02em, it)
#let lines(s) = if s != none and s != "" { s.split("\n").join(linebreak()) }

#set document(title: d.title, author: d.company.name)
#set text(font: ("Patra Text", "Patra Ext", "Patra Telugu", "Patra Hindi"), size: 10.5pt, fill: body-ink, lang: d.lang, fallback: false)
#set par(leading: 0.72em, spacing: 1.05em)
#set list(indent: 2pt, body-indent: 7pt, marker: text(fill: accent)[•], spacing: 0.85em)
#set enum(indent: 2pt, body-indent: 7pt, spacing: 0.85em)
#set table(stroke: none)
#show link: set text(fill: accent)

#show heading: it => block(above: if it.level == 1 { 23pt } else { 18pt }, below: 10pt, sticky: true, head(if it.level == 1 { 19pt } else if it.level == 2 { 14pt } else { 11.5pt }, weight: if it.level == 1 { 500 } else { 600 }, it.body))
#show outline.entry: it => link(it.element.location(), block(above: if it.level == 1 { 12pt } else { 8pt }, below: 0pt, text(fill: if it.level == 1 { ink } else { body-ink }, weight: if it.level == 1 { 600 } else { 400 }, it.indented(it.prefix(), it.inner()))))

#let runs(rs) = rs.map(r => {
  let t = if r.at("code", default: false) { box(fill: soft, inset: (x: 3pt), outset: (y: 2.5pt), radius: 2pt, text(font: ("Patra Code", "Patra Text", "Patra Ext", "Patra Telugu", "Patra Hindi"), size: 0.9em, r.s)) } else if r.at("bold", default: false) { text(weight: 600, fill: ink, r.s) } else { r.s }
  if "url" in r { link(r.url, t) } else { t }
}).join()

#let soft-box(it) = block(width: 100%, fill: soft, radius: 6pt, inset: (x: 13pt, y: 11pt), breakable: false, it)
#let grid-table(cols, aligns, header, rows) = table(
  columns: cols,
  align: (x, y) => aligns.at(x) + top,
  inset: (x: 8pt, y: 7.5pt),
  fill: (x, y) => if y == 0 { accent },
  stroke: (x, y) => if y > 0 { (bottom: 0.7pt + line-ink) },
  table.header(..header.map(h => text(fill: on-accent, weight: 600, h))),
  ..rows.flatten(),
)

#let blocks(list-of) = for b in list-of {
  if b.t == "h" { heading(level: b.level, runs(b.runs)) }
  else if b.t == "p" { par(runs(b.runs)) }
  else if b.t == "ul" { list(..b.items.map(runs)) }
  else if b.t == "ol" { enum(start: b.start, ..b.items.map(runs)) }
  else if b.t == "note" { v(3pt); soft-box(runs(b.runs)); v(3pt) }
  else if b.t == "code" { block(width: 100%, fill: rgb("#f6f9fe"), stroke: 0.7pt + line-ink, radius: 5pt, inset: 11pt, text(font: ("Patra Code", "Patra Text", "Patra Ext", "Patra Telugu", "Patra Hindi"), size: 9pt, fill: ink, lines(b.text))) }
  else if b.t == "table" { v(3pt); grid-table(b.cols.map(c => if c == 0 { auto } else { c * 1fr }), b.aligns.map(a => if a == "right" { right } else { left }), b.head.map(runs), b.rows.map(r => r.map(runs))); v(3pt) }
  else if b.t == "image" and has("picture") { v(3pt); block(width: 100%, radius: 6pt, clip: true, stroke: 0.7pt + line-ink, image(d.picture, width: 100%)); v(3pt) }
  else if b.t == "break" { pagebreak(weak: true) }
}

#let logo(size) = if has("logo") { box(width: size, height: size, align(center + horizon, image(d.logo, width: size, height: size, fit: "contain"))) }
#let brand(size: 40pt, name-size: 17pt, fill: top-ink, sub: top-quiet) = grid(columns: if has("logo") { (auto, auto) } else { (auto,) }, column-gutter: 11pt, align: horizon,
  ..if has("logo") { (logo(size),) },
  stack(spacing: 7pt, head(name-size, fill: fill, d.product.name), ..if d.product.line != "" { (text(size: 9pt, fill: sub, d.product.line),) }))

#let top-bar(title) = block(width: 100%, fill: top-fill, inset: (x: 18mm, y: 10mm), stroke: if light { (bottom: 1.5pt + accent) }, below: 0pt,
  grid(columns: (1fr, auto), align: horizon, column-gutter: 8mm, brand(), head(23pt, weight: 500, fill: top-ink, title)))

#let footer-line = context {
  set text(size: 8.5pt, fill: quiet)
  line(length: 100%, stroke: 0.7pt + line-ink)
  v(-5pt)
  grid(columns: (1fr, auto, 1fr), column-gutter: 10pt, d.company.name, align(center, d.footer), align(right)[#L.page #counter(page).display() / #counter(page).final().first()])
}

#let water = if has("watermark") { place(center + horizon, rotate(-32deg, head(74pt, fill: rgb(6, 18, 46, 20), d.watermark))) }

// QR code, link and code to check the document
#let verify = if has("qr") {
  block(width: 100%, breakable: false, stroke: 0.7pt + line-ink, radius: 6pt, inset: 10pt, grid(columns: (62pt, 1fr), column-gutter: 13pt, align: horizon,
    link(d.verify.url, image("/qr.svg", width: 62pt)),
    stack(spacing: 7pt, text(weight: 600, fill: ink, L.verifyTitle), text(size: 9pt, L.verifyText), link(d.verify.url, text(size: 9pt, d.verify.host + "/v/")), text(font: "Patra Code", size: 10pt, fill: ink, d.verify.code))))
}
#let signatures = if d.signers.len() > 0 {
  v(16pt)
  block(width: 100%, breakable: false, grid(columns: (1fr,) * calc.max(2, d.signers.len()), column-gutter: 18mm, ..d.signers.map(s => stack(spacing: 6pt,
    box(height: 42pt, width: 100%, if s.sign and has("signature") { align(bottom + left, image("/" + d.signature, height: 40pt, fit: "contain")) }),
    line(length: 100%, stroke: 0.7pt + rgb("#b9c6da")), text(size: 9.5pt, s.name)))))
}
#let ending(gap: true) = { signatures; if has("qr") { if gap { v(1fr) }; v(12pt, weak: true); verify } }

#let person(label, p) = if p.name != "" or p.address != "" {
  text(size: 9pt, fill: quiet, label)
  v(-5pt)
  if p.name != "" { head(11.5pt, p.name); v(-4pt) }
  lines((p.address, p.phone, p.gstin).filter(x => x != "").join("\n"))
}
#let facts() = grid(columns: (auto, 1fr), column-gutter: 14pt, row-gutter: 8pt, ..d.facts.map(f => (text(fill: quiet, f.at(0)), text(weight: 600, fill: ink, f.at(1)))).flatten())

#let money-table() = {
  grid-table(d.table.cols.map(c => if c == "1fr" { 1fr } else { auto }), d.table.aligns.map(a => if a == "right" { right } else { left }), d.table.head,
    d.table.rows.map(r => r.enumerate().map(((i, c)) => if i == 1 { stack(spacing: 6pt, text(weight: 600, fill: ink, c.at(0)), ..if c.at(1) != "" { (text(size: 9pt, fill: quiet, lines(c.at(1))),) }) } else { c })))
  v(-4pt)
  align(right, block(width: 86mm, breakable: false, {
    set align(left)
    for s in d.sums { block(width: 100%, inset: (x: 8pt, y: 4.5pt), above: 0pt, below: 0pt, grid(columns: (1fr, auto), s.at(0), text(weight: 600, fill: ink, s.at(1)))) }
    block(width: 100%, fill: soft, radius: 5pt, inset: (x: 8pt, y: 9pt), above: 5pt, grid(columns: (1fr, auto), align: horizon, head(12.5pt, d.total.at(0)), head(12.5pt, d.total.at(1))))
  }))
  if has("words") { v(2pt); text(size: 9.5pt)[#L.words: #text(weight: 600, fill: ink, d.words)] }
}

#let plain-page(it) = { set page(paper: "a4", margin: (x: 18mm, top: 18mm, bottom: 21mm), footer: footer-line, footer-descent: 5mm, foreground: water); it }

#let art-cover() = {
  set page(paper: "a4", margin: 0pt, footer: none, foreground: water)
  block(width: 100%, height: 100%, fill: if light { white } else { gradient.radial(rgb("#0a1f4d"), rgb("#050a18"), center: (12%, 100%), radius: 80%) }, {
    place(bottom + right, dx: 40mm, dy: 28mm, image("/cover.svg", width: 185mm))
    if light { place(top, rect(width: 100%, height: 4mm, fill: accent)) }
    pad(x: 20mm, top: 22mm, {
      brand(size: 44pt, name-size: 18pt)
      v(34mm)
      set par(leading: 0.6em)
      head(37pt, weight: 500, fill: top-ink, d.cover.title)
      if d.cover.mark != "" { linebreak(); head(37pt, weight: 500, fill: mark-ink, d.cover.mark) }
      set par(leading: 0.72em)
      v(5mm)
      block(width: 125mm, text(size: 12.5pt, fill: top-quiet, lines(d.cover.text)))
    })
  })
}

// ---------- The kinds of documents ----------
#let kind = d.kind
#if kind in ("quotation", "invoice", "receipt") {
  set page(paper: "a4", margin: (x: 18mm, top: 18mm, bottom: 21mm), footer: footer-line, footer-descent: 5mm, foreground: water)
  block(width: 100%, outset: (x: 18mm, top: 18mm), above: 0pt, below: 11mm, fill: top-fill, stroke: if light { (bottom: 1.5pt + accent) }, inset: (bottom: 9mm), {
    v(-7mm)
    grid(columns: (1fr, auto), align: horizon, column-gutter: 8mm, brand(), head(23pt, weight: 500, fill: top-ink, d.heading))
  })
  grid(columns: (1fr, 1fr, 60mm), column-gutter: 7mm, person(L.to, d.to), person(L.from, d.from), facts())
  v(3mm)
  if kind == "receipt" { soft-box({ text(size: 9.5pt, L.received); v(-2pt); head(24pt, d.total.at(1)); if has("words") { v(-2pt); text(size: 9.5pt, d.words) } }) } else { money-table() }
  if d.blocks.len() > 0 { v(2mm); blocks(d.blocks) }
  if has("payment") { v(4mm); block(width: 100%, fill: soft, radius: 6pt, inset: 12pt, breakable: false, grid(columns: if has("payQr") { (1fr, 70pt) } else { (1fr,) }, column-gutter: 12pt, { head(11.5pt, L.pay); v(-3pt); lines(d.payment) }, ..if has("payQr") { (box(fill: white, inset: 4pt, radius: 3pt, image("/pay.svg", width: 62pt)),) })) }
  ending()
} else if kind == "letter" {
  set page(paper: "a4", margin: (x: 22mm, top: 18mm, bottom: 21mm), footer: footer-line, footer-descent: 5mm, foreground: water)
  block(width: 100%, outset: (x: 22mm, top: 18mm), above: 0pt, below: 12mm, fill: top-fill, stroke: if light { (bottom: 1.5pt + accent) }, inset: (bottom: 9mm), { v(-7mm); brand() })
  set text(size: 11pt)
  align(right, d.date)
  lines(d.to.name + "\n" + d.to.address)
  v(4mm)
  if has("subject") { text(weight: 600, fill: ink, d.subject); v(1mm) }
  blocks(d.blocks)
  ending()
} else if kind in ("proposal", "report") {
  art-cover()
  plain-page({
    if d.contents { head(19pt, weight: 500, L.contents); v(4pt); outline(title: none, depth: 2, indent: 12pt); pagebreak() }
    blocks(d.blocks)
    if has("table") { block(above: 20pt, below: 9pt, sticky: true, head(14pt, L.price)); money-table() }
    ending()
  })
} else if kind == "brochure" {
  set page(paper: "a4", margin: 0pt, footer: none, foreground: water)
  block(width: 100%, fill: if light { white } else { gradient.radial(rgb("#0a1f4d"), rgb("#050a18"), center: (12%, 100%), radius: 80%) }, stroke: if light { (bottom: 1.5pt + accent) }, inset: (x: 18mm, top: 14mm, bottom: 12mm), below: 0pt, {
    brand()
    v(9mm)
    { set par(leading: 0.6em); head(33pt, weight: 500, fill: top-ink, d.cover.title); if d.cover.mark != "" { linebreak(); head(33pt, weight: 500, fill: mark-ink, d.cover.mark) } }
    v(3mm)
    block(width: 130mm, text(size: 12pt, fill: top-quiet, lines(d.cover.text)))
    if has("picture") { v(5mm); block(width: 100%, height: 96mm, radius: 7pt, clip: true, stroke: 0.7pt + if light { line-ink } else { rgb("#33466b") }, image(d.picture, width: 100%, height: 100%, fit: "cover")) }
  })
  block(width: 100%, inset: (x: 18mm, top: 10mm), above: 0pt, grid(columns: (1fr, 1fr, 1fr), column-gutter: 9mm, row-gutter: 8mm, ..d.features.map(f => { head(11.5pt, f.at(0)); v(-3pt); text(size: 10pt, f.at(1)) })))
  v(1fr)
  block(width: 100%, inset: (x: 18mm, bottom: 10mm), { if has("qr") { verify; v(4mm) }; line(length: 100%, stroke: 0.7pt + line-ink); v(-3pt); grid(columns: (1fr, auto), text(size: 9.5pt, fill: ink, weight: 600, d.contact.at(0)), text(size: 9.5pt, d.contact.at(1))) })
} else if kind == "certificate" {
  set page(width: 297mm, height: 210mm, margin: 11mm, foreground: water)
  block(width: 100%, height: 100%, stroke: 3.2pt + accent, radius: 6pt, inset: 5pt, block(width: 100%, height: 100%, stroke: 0.7pt + accent.lighten(55%), radius: 3pt, inset: (x: 28mm, y: 10mm), align(center, {
    v(1fr)
    if has("logo") { logo(56pt); v(-4pt) }
    head(14pt, fill: if light or true { accent.darken(12%) } else { ink }, d.product.name)
    v(4mm)
    head(32pt, weight: 500, d.heading)
    v(3mm)
    text(size: 11pt, d.before)
    v(-1mm)
    head(25pt, fill: accent.darken(12%), d.to.name)
    v(-1mm)
    block(width: 172mm, text(size: 12pt, lines(d.after)))
    v(1fr)
    grid(columns: if has("qr") { (1fr, auto) } else { (1fr,) }, column-gutter: 14mm, align: bottom, { set align(left); signatures; v(5pt); text(size: 9pt, fill: quiet, d.footer) },
      ..if has("qr") { (stack(spacing: 5pt, link(d.verify.url, image("/qr.svg", width: 58pt)), text(size: 8pt, L.verifyShort), text(font: "Patra Code", size: 8pt, fill: ink, d.verify.code)),) })
  })))
}
