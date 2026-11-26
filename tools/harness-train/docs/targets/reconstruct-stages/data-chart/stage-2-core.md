# data-chart: the core

## Layout and colour (the finished CSS, without its finishing touches)

```css
* {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}
html,
      body {
  margin: 0;
  width: 1920px;
  height: 1080px;
  overflow: hidden;
  background-color: #faf9f6;
}
[data-composition-id="data-chart"] {
  width: 1920px;
  height: 1080px;
  background-color: #faf9f6;
  font-family: "Libre Franklin", sans-serif;
  color: #333;
  display: flex;
  justify-content: center;
  align-items: center;
  overflow: hidden;
}
[data-composition-id="data-chart"] .chart-container {
  width: 1600px;
  height: 900px;
  display: flex;
  flex-direction: column;
  position: relative;
  transform-origin: center center;
}
[data-composition-id="data-chart"] .header {
  margin-bottom: 40px;
  text-align: left;
}
[data-composition-id="data-chart"] .headline {
  font-family: "Libre Baskerville", serif;
  font-size: 42px;
  margin: 0;
  padding: 0;
  clip-path: inset(0 100% 0 0);
}
[data-composition-id="data-chart"] .subtitle {
  font-size: 16px;
  color: #666;
  margin: 8px 0 16px 0;
  clip-path: inset(0 100% 0 0);
}
[data-composition-id="data-chart"] .key {
  display: flex;
  gap: 24px;
  opacity: 0;
}
[data-composition-id="data-chart"] .key-item {
  display: flex;
  align-items: center;
  gap: 8px;
}
[data-composition-id="data-chart"] .key-box {
  width: 10px;
  height: 10px;
  background-color: #5c5c5c;
}
[data-composition-id="data-chart"] .key-line {
  width: 16px;
  height: 1.5px;
  background-color: #326fa8;
}
[data-composition-id="data-chart"] .key-text {
  font-size: 13px;
  color: #666;
}
[data-composition-id="data-chart"] .chart-svg {
  width: 100%;
  height: 600px;
  overflow: visible;
}
[data-composition-id="data-chart"] .source {
  position: absolute;
  bottom: 0;
  left: 0;
  font-size: 11px;
  color: #999;
  opacity: 0;
}
[data-composition-id="data-chart"] .grid-line {
  stroke: #e8e8e8;
  stroke-width: 0.5px;
  opacity: 0;
}
[data-composition-id="data-chart"] .axis-label {
  font-size: 14px;
  fill: #666;
}
[data-composition-id="data-chart"] .bar {
  fill: #5c5c5c;
}
[data-composition-id="data-chart"] .bar-label {
  font-size: 14px;
  fill: #333;
  opacity: 0;
}
[data-composition-id="data-chart"] .line-label {
  font-size: 14px;
  fill: #326fa8;
  font-weight: 600;
  opacity: 0;
}
```

## Text

- h1.headline: "Monthly Revenue vs. Conversion Rate"
- p.subtitle: "Jan–Jun 2024, in thousands"
- span.key-text: "Revenue"
- span.key-text: "Conversion Rate"
- text.axis-label: "Jan"
- text.axis-label: "Feb"
- text.axis-label: "Mar"
- text.axis-label: "Apr"
- text.axis-label: "May"
- text.axis-label: "Jun"
- text.bar-label: "$8K"
- text.bar-label: "$12K"
- text.bar-label: "$15K"
- text.bar-label: "$11K"
- text.bar-label: "$18K"
- text.bar-label: "$22K"
- text.line-label: "0.0%"
- text.line-label: "0.0%"
- text.line-label: "0.0%"
- text.line-label: "0.0%"
- text.line-label: "0.0%"
- text.line-label: "0.0%"
- div.source: "Source: Internal analytics"
- style: "[data-composition-id="data-chart"] { width: 1920px; height: 1080px; background-color: #faf9f6; font-family: "Libre Franklin", sans-serif; color: #333; display: flex; justify-content: center; align-ite"
- script: "(function () { const svg = document.querySelector('[data-composition-id="data-chart"] .chart-svg'); const tl = gsap.timeline({ paused: true }); // Data const months = ["Jan", "Feb", "Mar", "Apr", "May"

## Shapes

- g.gridlines: {}
- line.grid-line: {"x1":"100","y1":"500","x2":"1500","y2":"500"}
- line.grid-line: {"x1":"100","y1":"400","x2":"1500","y2":"400"}
- line.grid-line: {"x1":"100","y1":"300","x2":"1500","y2":"300"}
- line.grid-line: {"x1":"100","y1":"200","x2":"1500","y2":"200"}
- line.grid-line: {"x1":"100","y1":"100","x2":"1500","y2":"100"}
- g.x-axis-labels: {}
- text.axis-label: {"x":"271.42857142857144","y":"630"}
- text.axis-label: {"x":"482.85714285714283","y":"630"}
- text.axis-label: {"x":"694.2857142857142","y":"630"}
- text.axis-label: {"x":"905.7142857142857","y":"630"}
- text.axis-label: {"x":"1117.142857142857","y":"630"}
- text.axis-label: {"x":"1328.5714285714284","y":"630"}
- g.bars-group: {}
- rect.bar: {"x":"231.42857142857144","y":"600","width":"80","height":"0"}
- rect.bar: {"x":"442.85714285714283","y":"600","width":"80","height":"0"}
- rect.bar: {"x":"654.2857142857142","y":"600","width":"80","height":"0"}
- rect.bar: {"x":"865.7142857142857","y":"600","width":"80","height":"0"}
- rect.bar: {"x":"1077.142857142857","y":"600","width":"80","height":"0"}
- rect.bar: {"x":"1288.5714285714284","y":"600","width":"80","height":"0"}
- g.bar-labels-group: {}
- text.bar-label: {"x":"271.42857142857144","y":"430"}
- text.bar-label: {"x":"482.85714285714283","y":"350"}
- text.bar-label: {"x":"694.2857142857142","y":"290"}
- text.bar-label: {"x":"905.7142857142857","y":"370"}
- text.bar-label: {"x":"1117.142857142857","y":"230"}
- text.bar-label: {"x":"1328.5714285714284","y":"150"}
- g.line-group: {}
- path.conversion-path: {"fill":"none","stroke":"#326FA8","stroke-width":"1.5","d":"M 271.42857142857144,390 L 482.85714285714283,320.00000000000006 L 694.2857142857142,280 L 905.7142857142857,310 L 1117.142857142857,220 L 1328.5714285714284,179.99999999999994","style":"stroke-dasharray: 1096.41; stroke-dashoffset: 1096.41;"}
- circle.line-dot: {"r":"5","fill":"#326FA8","style":"opacity: 0"}
- g.line-labels-group: {}
- text.line-label: {"x":"271.42857142857144","y":"375"}
- text.line-label: {"x":"482.85714285714283","y":"305.00000000000006"}
- text.line-label: {"x":"694.2857142857142","y":"265"}
- text.line-label: {"x":"905.7142857142857","y":"295"}
- text.line-label: {"x":"1117.142857142857","y":"205"}
- text.line-label: {"x":"1328.5714285714284","y":"164.99999999999994"}
- line: {"x1":"100","y1":"600","x2":"1500","y2":"600","stroke":"black","stroke-width":"1"}

## Timeline (exact)

- 0.00 s +1.20 s, power1.inOut: h1.headline → {"clipPath":"inset(0 0% 0 0)"}
- 0.20 s +1.20 s, power1.inOut: p.subtitle → {"clipPath":"inset(0 0% 0 0)"}
- 0.50 s +1.50 s, power2.out: line.grid-line → {"opacity":1}
- 1.00 s +0.40 s, power2.out: div.key → {"opacity":1}
- 1.50 s +0.80 s, power2.out: rect.bar → {"attr":"{\"height\":160,\"y\":440}"}
- 2.00 s +0.80 s, power2.out: rect.bar → {"attr":"{\"height\":240,\"y\":360}"}
- 2.30 s +0.30 s, power2.out: text.bar-label → {"opacity":1}
- 2.50 s +0.80 s, power2.out: rect.bar → {"attr":"{\"height\":300,\"y\":300}"}
- 2.80 s +0.30 s, power2.out: text.bar-label → {"opacity":1}
- 3.00 s +0.80 s, power2.out: rect.bar → {"attr":"{\"height\":220,\"y\":380}"}
- 3.30 s +0.30 s, power2.out: text.bar-label → {"opacity":1}
- 3.50 s +0.80 s, power2.out: rect.bar → {"attr":"{\"height\":360,\"y\":240}"}
- 3.80 s +0.30 s, power2.out: text.bar-label → {"opacity":1}
- 4.00 s +0.80 s, power2.out: rect.bar → {"attr":"{\"height\":440,\"y\":160}"}
- 4.30 s +0.30 s, power2.out: text.bar-label → {"opacity":1}
- 4.50 s +3.00 s, none: path.conversion-path → {"strokeDashoffset":0}
- 4.50 s +0.00 s, custom: circle.line-dot → {"opacity":1,"attr":"{\"cx\":271.42857142857144,\"cy\":390}"}
- 4.50 s +0.60 s, none: circle.line-dot → {"attr":"{\"cx\":482.85714285714283,\"cy\":320.00000000000006}"}
- 4.70 s +0.10 s, power2.out: text.line-label → {"opacity":1}
- 4.70 s +0.80 s, power2.out: [object Object] → {"val":2.1}
- 4.80 s +0.30 s, power2.out: text.bar-label → {"opacity":1}
- 5.10 s +0.60 s, none: circle.line-dot → {"attr":"{\"cx\":694.2857142857142,\"cy\":280}"}
- 5.30 s +0.10 s, power2.out: text.line-label → {"opacity":1}
- 5.30 s +0.80 s, power2.out: [object Object] → {"val":2.8}
- 5.70 s +0.60 s, none: circle.line-dot → {"attr":"{\"cx\":905.7142857142857,\"cy\":310}"}
- 5.90 s +0.10 s, power2.out: text.line-label → {"opacity":1}
- 5.90 s +0.80 s, power2.out: [object Object] → {"val":3.2}
- 6.30 s +0.60 s, none: circle.line-dot → {"attr":"{\"cx\":1117.142857142857,\"cy\":220}"}
- 6.50 s +0.10 s, power2.out: text.line-label → {"opacity":1}
- 6.50 s +0.80 s, power2.out: [object Object] → {"val":2.9}
- 6.90 s +0.60 s, none: circle.line-dot → {"attr":"{\"cx\":1328.5714285714284,\"cy\":179.99999999999994}"}
- 7.10 s +0.10 s, power2.out: text.line-label → {"opacity":1}
- 7.10 s +0.80 s, power2.out: [object Object] → {"val":3.8}
- 7.70 s +0.10 s, power2.out: text.line-label → {"opacity":1}
- 7.70 s +0.80 s, power2.out: [object Object] → {"val":4.2}
- 9.00 s +0.50 s, power2.out: div.source → {"opacity":1}
