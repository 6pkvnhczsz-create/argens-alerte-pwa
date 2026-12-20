export const analysisStyle=`
*{box-sizing:border-box}
:root{--ink:#143349;--teal:#026860;--blue:#226ba8;--line:#d7e5ea;--soft:#516776;--pad:24px}
/* Keep links and keyboard focus below the pinned shortcuts. */
html{--page:#f1f6f8;--nav-row:max(44px,3rem);--nav-gap:8px;--nav-height:calc(var(--nav-row) + 2 * var(--nav-gap));scroll-padding-top:var(--nav-height)}
body{margin:auto;padding:20px;max-width:950px;color:var(--ink);background:var(--page);font:16px/1.45 system-ui,sans-serif;font-variant-numeric:tabular-nums}
a,summary{color:var(--teal);font-weight:650;text-underline-offset:3px}
a:hover,summary:hover{text-decoration:underline}
a:focus-visible,summary:focus-visible,input:focus-visible,button:focus-visible{outline:3px solid #ba5919;outline-offset:3px}
h1,h2,h3,p{margin:0}h1{font-size:2.1rem;letter-spacing:-.055em}h2{font-size:1.33rem;line-height:1.25;letter-spacing:-.027em}h3{font-size:1.1rem;letter-spacing:-.015em}
p{margin-top:12px}small,footer{display:block;color:var(--soft);font-size:.86rem;margin-top:6px}
.spread,.links,.line,.subline,.paging{display:flex;align-items:center;justify-content:space-between;gap:8px 18px;flex-wrap:wrap}
header{margin-bottom:6px}header .spread:first-child{font-size:.9rem;margin-bottom:6px}header a,nav a,.switch a,.paging a{text-decoration:none}
header small{margin:0}
.switch{display:flex;align-items:center;gap:3px}
nav{position:sticky;top:0;z-index:10;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:var(--nav-gap);padding-block:var(--nav-gap);margin-bottom:6px;background:var(--page)}
nav a{display:flex;align-items:center;justify-content:center;text-align:center;line-height:1.2;padding:1px 6px;border-radius:10px;background:white;border:1px solid #c9dde3;min-height:var(--nav-row);overflow-wrap:anywhere}
/* The last clicked fragment stays in the URL while scrolling. Highlight the
   section at the reading line just below the shortcuts instead. */
@supports (timeline-scope: --hours) and (animation-timeline: --hours) and (view-timeline-inset: 1px) {
 body{timeline-scope:--hours,--chart,--days;--reading-line:calc(var(--nav-height) + 2rem)}
 #stundenwerte{view-timeline-name:--hours}
 #verlauf{view-timeline-name:--chart}
 #archiv{view-timeline-name:--days}
 #stundenwerte,#verlauf,#archiv{view-timeline-inset:var(--reading-line) calc(100% - var(--reading-line) - 1px)}
 @keyframes current-section{from,to{background:var(--teal);color:white;border-color:var(--teal)}}
 nav a{animation:current-section auto linear}
 nav a[href="#stundenwerte"]{animation-timeline:--hours}
 nav a[href="#verlauf"]{animation-timeline:--chart}
 nav a[href="#archiv"]{animation-timeline:--days}
}
nav a:hover,.today:hover{box-shadow:0 2px 6px #14385321}
section{padding:var(--pad);border:1px solid var(--line);border-radius:17px;background:#fff;margin-bottom:15px;scroll-margin-top:10px}
.lead{border-top:4px solid #087770}
.tag{color:#7d3e09;background:#fff0d9;border-radius:20px;padding:4px 11px;font-size:.82rem;font-weight:700}
.metrics,.sources{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin-top:16px}
.metrics>*,.sources>div{background:#e8f6f4;border-radius:11px;color:#045f58;padding:14px}
.metrics span{font-weight:640;font-size:.95rem}.metrics b,.sources b{display:block;font-size:1.68rem;letter-spacing:-.03em}
.metrics small{margin:1px 0 0}.metrics .prediction{background:#fff6e9;color:#80400d}
.safety{border-top:1px solid var(--line);padding-top:10px;margin-top:13px}
.notice,.hint{color:#73430f;background:#fff6e7;font-size:.94rem;padding:10px 12px;border-radius:10px}
.switch{border-radius:11px;background:#edf3f5;padding:3px}
.switch a{font-size:.86rem;color:#355667;padding:7px 12px;border-radius:9px;text-align:center}
.switch a[aria-current]{background:var(--ink);color:#fff}
.subline{justify-content:flex-start;font-size:.94rem;margin:14px 0 0;gap:4px 12px}.subline span{color:var(--soft);font-size:.86rem}
.figure{--side:43px;--rh:82px;--gh:114px;--gap:43px;--tot:calc(var(--rh) + var(--gh) + var(--gap));margin:45px 5px 0 0;padding:0 0 108px var(--side)}
.plot{position:relative;height:var(--tot);isolation:isolate}
.guide,.midnight,.burst{position:absolute;top:0;height:100%;width:0;border-left:1px solid #e1eaef;pointer-events:none}
.guide span{position:absolute;top:calc(100% + 6px);left:0;white-space:nowrap;transform:translateX(-50%);font-size:.79rem;color:var(--soft)}
.guide.g4 span{transform:translateX(-94%)}.midnight{border-left:1px dashed #7b94a1}
.burst{border-left:2px dashed #377dcc;opacity:.72;z-index:2}
.rainplot,.riverplot{position:relative;background:linear-gradient(to bottom,transparent 49.6%,#e0ebee 49.6%,#e0ebee 50.4%,transparent 50.4%);border-block:1px solid var(--line)}
.rainplot{display:flex;height:var(--rh)}.riverplot{margin-top:var(--gap);height:var(--gh)}
.plotlabel{position:absolute;left:calc(-1 * var(--side));top:-29px;color:var(--blue);font-size:.9rem;background:white;padding-right:6px;z-index:3}
.riverplot .plotlabel{color:var(--teal)}
.axis{position:absolute;left:calc(-1 * var(--side));width:calc(var(--side) - 8px);top:-9px;bottom:-9px;display:flex;flex-direction:column;justify-content:space-between;text-align:right;font-size:.8rem;color:var(--soft)}
.column{flex:none;display:flex;justify-content:center;align-items:flex-end}
.column.missing{background:repeating-linear-gradient(130deg,#dce6ed88 0 2px,#f5f8fa77 2px 6px)}
.bar{background:#438acd;border-radius:3px 3px 0 0;width:78%;min-height:3px}
.riverplot svg{display:block;width:100%;height:100%;overflow:visible}
.mark,.single{position:absolute;display:block;transform:translate(-50%,-50%);border-radius:50%;width:12px;height:12px;background:var(--teal);border:2px solid #fff;box-shadow:0 0 0 1px var(--teal);z-index:3}
.mark.rise{background:#8551a6;box-shadow:0 0 0 1px #8551a6}
.future{position:absolute;background:#fff2df;right:0;top:0;bottom:0;border-left:1px dashed #ca8951}
.legend{color:#954b10;margin-left:17px;font-size:.81rem}
.estimate{position:absolute;width:10px;height:10px;display:block;transform:translate(-50%,-50%);background:#b55613;border:1px solid white;box-shadow:0 0 0 1px #b55613;border-radius:50%;z-index:3}
.single{width:5px;height:5px;box-shadow:none;border:0}
.nodata{position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);padding:4px;background:white;text-align:center;color:var(--soft);font-size:.88rem}
.pick{width:1px;height:1px;margin:0;opacity:0;position:absolute;top:0;left:0}
.hot{position:absolute;top:0;height:100%;z-index:5;cursor:crosshair}
.hot:hover,.pick:checked+.hot{background:#226ba818;border-inline:1px solid #226ba846}
.pick:focus-visible+.hot{outline:2px solid var(--blue)}
.readout{position:absolute;top:calc(100% + 34px);left:calc(-1 * var(--side));right:-5px;background:#f0f6f9;display:none;align-items:center;justify-content:space-between;border-radius:11px;min-height:62px;font-size:.93rem}
.multiday{padding-bottom:128px}.multiday .guide span{text-align:center;line-height:1.28}
.multiday .readout{top:calc(100% + 51px)}
.pick:checked+.hot+.readout{display:flex}
.readout div{text-align:center}.readout div span{display:inline-block;margin-left:20px;color:var(--blue);font-weight:650}
.readout div span+span{color:var(--teal)}.readout label{cursor:pointer;min-width:42px;padding:5px;text-align:center;font-size:1.45rem;color:var(--teal);font-weight:700}
.readout .muted{opacity:.3;cursor:default}
.quality{font-size:.8rem;margin:0}.reaction,.other{margin-top:17px}#regen-und-pegel>.spread a,.reaction>a{font-size:.86rem}.reaction>a{display:inline-block;margin-top:8px}.rangehint{margin-top:7px;color:var(--soft);font-size:.86rem}
.timeline{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:16px 0 9px}
.timeline>div{position:relative;padding-left:16px}
.timeline>div:before{content:"";width:9px;height:9px;border-radius:50%;position:absolute;top:6px;left:0;background:#438acd}
.timeline>div:nth-child(2):before{background:#8551a6}.timeline>div:last-child:before{background:var(--teal)}
.timeline span{font-size:.89rem;color:var(--soft)}.timeline strong{display:block;font-size:1.1rem}.timeline small{margin-top:1px}
.takeaway{background:#ebf6f4;padding:11px 14px;border-radius:10px;color:#15544f}
.quiet,.empty,.other{color:var(--soft);font-size:.94rem}.empty{padding:20px 10px;background:#f3f8fa;text-align:center;border-radius:10px}
details,.line{margin-top:14px;padding-top:12px;border-top:1px solid var(--line)}
summary{cursor:pointer}details[open]>summary{margin-bottom:10px}.scroll{overflow-x:auto;margin-top:10px}
table{width:100%;border-collapse:collapse;font-size:.92rem}th,td{text-align:right;border-bottom:1px solid var(--line);padding:9px 4px}th:first-child{text-align:left}
form{display:flex;gap:6px}button,input{font:inherit;font-size:.9rem;min-width:0;background:#fff;color:var(--ink);border:1px solid #b5cdd7;border-radius:8px;padding:7px 9px}
button{color:white;background:var(--teal);border-color:var(--teal);font-weight:650;cursor:pointer}
.dayrow{display:grid;grid-template-columns:1fr 1fr 1.2fr 14px;gap:12px;align-items:center;border-bottom:1px solid #dfe9ed;color:var(--ink);font-weight:400;text-decoration:none;padding:10px 9px}
.dayrow b{font-weight:650}.dayrow:hover,.dayrow[aria-current]{background:#edf7f6;text-decoration:none}
.dayrow small{margin-top:0;font-size:.81rem}.dayrow span:nth-child(2) b{color:#1c629e}.dayrow span:nth-child(3){text-align:right;color:var(--teal)}
.dayrow i{display:block;height:4px;border-radius:5px;background:#75aee2;margin-top:4px;min-width:3px}
.dayrow span:last-child{font-size:1.32rem;text-align:right;color:var(--teal)}
.titles,.titles:hover{background:#eef4f7;color:#466071;font-size:.85rem;font-weight:650;border-radius:9px 9px 0 0;margin-top:14px}
.paging{margin:14px 0 8px;font-size:.91rem}
.sources{grid-template-columns:repeat(2,minmax(0,1fr))}.sources b{font-size:1.1rem;margin-top:4px}
.links{justify-content:flex-start;margin-top:12px}.line{flex-wrap:nowrap}.line strong{white-space:nowrap}
.background p,.background details{font-size:.94rem}footer{margin:12px 0 22px}
#regen-und-pegel{border-top:1px solid var(--line);margin-top:20px;padding-top:18px;scroll-margin-top:10px}
#stundenwerte:focus,#regen-und-pegel:focus{outline:2px solid #86b6d5;outline-offset:1px}
.hoursnote{margin:12px 0 8px;color:var(--soft);font-size:.89rem}
.hourlist{max-height:min(65vh,490px);overflow:auto;border-radius:10px;border:1px solid var(--line);background:white}
.hourlist table{border-collapse:separate;border-spacing:0}
.hourlist th,.hourlist td{padding:10px 12px;white-space:nowrap;line-height:1.35}
.hourlist thead th{position:sticky;top:0;background:#f0f5f8;color:#375669;font-size:.88rem}
.hourlist tbody th{font-weight:500}.hourlist .hourday th{background:#e7f2f2;color:#095951;font-weight:700}
.hourday th{font-size:.9rem}.hourlist small{margin-top:2px}.rainy td:nth-child(2){color:var(--blue);font-weight:750;background:#f3f8ff}
.hourlist tbody td:nth-child(3){color:#055f59;font-weight:600}
.hourlist tr>:nth-child(4){width:1%;color:var(--soft)}
.change{color:var(--soft);white-space:nowrap;font-weight:750}.change.up{color:#bd242b}.change.down{color:#08723c}
.readout .change{margin-left:5px}
.hourlist tr:last-child>*{border-bottom:0}
.scores{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:12px 0}
.scores>div{background:#eff6f8;padding:14px;border-radius:11px}
.scores b{display:block;color:var(--teal);font-size:1.26rem;margin:3px 0}
.scores small{margin:0}.accuracy details p{font-size:.95rem}
@media(max-width:720px){
 html{--nav-row:max(44px,2.75rem);--nav-gap:6px}
 .metrics{grid-template-columns:repeat(2,minmax(0,1fr))}
 .metrics>*{padding:10px 13px}.metrics b{font-size:1.42rem}.metrics small{font-size:.81rem}.metrics span{font-size:.87rem}
 .timeline{display:block}.timeline>div{display:grid;grid-template-columns:44% 56%;align-items:baseline;padding:7px 0 7px 16px;border-bottom:1px solid var(--line)}
 .timeline>div:before{top:14px}.timeline strong{text-align:right;font-size:.95rem}.timeline small{grid-column:span 2}
 .readout strong{display:block;font-size:.83rem}.readout div span{margin:2px 5px 0;font-size:.82rem}
 .sources{grid-template-columns:1fr}.sources>div{padding:10px}.sources b{display:inline;margin-left:10px}
}
@media(max-width:590px){
 body{padding:12px;font-size:15px;--pad:15px}header .spread:first-child{font-size:.84rem;margin-bottom:4px}header small{font-size:.78rem}
 header{margin-bottom:3px}h1{font-size:1.8rem}h2{font-size:1.16rem}.lead h2{flex:1;min-width:150px}.tag{padding:4px 8px;font-size:.75rem}
 nav{grid-template-columns:1.25fr .78fr 1.15fr}
 nav a{font-size:min(.9rem,4vw);padding-inline:3px}
 section{border-radius:13px;margin-bottom:11px}.spread{gap:9px}.switch{width:100%;justify-content:space-around}.switch a{padding:7px 6px;font-size:.82rem;flex:auto}
 .subline{font-size:.91rem}.subline span{font-size:.8rem}.figure{--side:35px;--rh:73px;--gh:108px;--gap:41px;margin-top:43px}
 .axis,.guide span{font-size:.73rem}.plotlabel{font-size:.84rem}.dayrow{gap:5px;padding:10px 4px;grid-template-columns:.75fr .99fr 1.4fr 10px;font-size:.89rem}
 .dayrow small{font-size:.75rem}.titles{font-size:.78rem}.paging{font-size:.81rem;gap:4px}.paging b{font-weight:500}
 small{font-size:.83rem}th,td{font-size:.78rem}form{width:100%}form input{flex:1}.hourtable summary{font-size:.92rem}
}
@media(max-width:590px){
 .hourlist th,.hourlist td{padding:10px 4px;font-size:.83rem}.hourlist thead th,.hourday div{font-size:.82rem}
 .scores{gap:7px}.scores>div{padding:11px 9px;font-size:.85rem}
 .scores b{font-size:1.01rem}.scores small{font-size:.79rem}
}
@media(max-width:440px){
 .hourlist th,.hourlist td{white-space:normal}
 .hourlist td:nth-child(3){text-wrap:balance}
 .hourlist thead th{font-size:.77rem}
}
@media(max-width:389px){
 .hourlist th,.hourlist td{font-size:.78rem;padding-inline:3px}.hourday div{font-size:.76rem}
}
@media(max-width:365px){
 .hourlist th,.hourlist td{font-size:.77rem;padding-inline:2px;letter-spacing:-.02em}
 .hourlist thead th{font-size:.74rem}
 .scores{grid-template-columns:1fr}

 body{padding:7px;--pad:11px}header small{font-size:.72rem}.dayrow b{font-size:.8rem}.dayrow small{font-size:.7rem}.axis,.guide span{font-size:.68rem}
 .readout label{min-width:29px;font-size:1.15rem}.readout div span{font-size:.75rem;margin-inline:3px}.switch a{font-size:.76rem}.timeline span{font-size:.83rem}
}
`;
