// Modes and layout of Explorar (explore.mjs) and the page that hosts them (index.html).
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {exploreLayout,initialMode} from '../explore.mjs';

test('layout from the space available (the nine sizes of the acceptance list)',()=>{
 const want={'1920x1080':'wide','1440x900':'wide','1366x768':'wide','1280x720':'wide','1024x768':'compact','768x1024':'compact','430x932':'stack','390x844':'stack','375x667':'stack','844x390':'compact','667x375':'landscape'};
 for(const [k,v] of Object.entries(want)){const [w,h]=k.split('x').map(Number);assert.equal(exploreLayout(w,h),v,k)}
});

test('initial mode: the last choice; a first visit opens Explorar unless a link sets a precise state',()=>{
 assert.equal(initialMode(null,false),'explore');assert.equal(initialMode(null,true),'practice');
 for(const m of ['explore','practice','solve'])assert.equal(initialMode(m,true),m);
 assert.equal(initialMode('bogus',false),'explore');
});

test('page: three modes, the Explore stage and the Resolve panel are present, styles linked',()=>{
 const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
 for(const m of ['explore','practice','solve'])assert.match(html,new RegExp(`data-mode="${m}"`),m);
 assert.match(html,/<section id="explore"/);assert.match(html,/<aside id="resolver"/);assert.match(html,/id="tab-resolver"/);
 assert.match(html,/href="explore\.css"/);
 // Explore's root rules are id-scoped: a class selector would also match body.explore (the mode flag on <body>)
 const css=fs.readFileSync(new URL('../explore.css',import.meta.url),'utf8');assert.doesNotMatch(css,/(^|[},])\s*\.explore\s*[{,]/m);
});
