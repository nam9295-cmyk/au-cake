import React from 'react'
import assert from 'node:assert/strict'

// Exercise the form handlers without a server/browser service. Child markup can
// be rendered with ReactDOM; only SDK calls, UI contexts and browser APIs are doubled.
export function mount(Component, props, context = ctx => ctx._currentValue) {
  const slots=[], effects=[]; let index, tree
  const hooks={
    useContext:context,
    useState(initial){ const i=index++; if(!(i in slots)) slots[i]=typeof initial==='function'?initial():initial
      return [slots[i],v=>{slots[i]=typeof v==='function'?v(slots[i]):v}] },
    useRef(value){return hooks.useState(()=>({current:value}))[0]},
    useCallback(fn,deps){
      const i=index++,previous=slots[i]
      if(!previous || !deps || deps.length!==previous.deps?.length || deps.some((d,j)=>!Object.is(d,previous.deps[j]))) slots[i]={fn,deps}
      return slots[i].fn
    },
    useId(){return hooks.useState(()=>`fixture-${index}`)[0]},
    useEffect(fn,deps){const i=index++;if(!slots[i]||deps.some((d,j)=>d!==slots[i][j])){slots[i]=deps;effects.push(fn)}},
  }
  function render(){index=0;const internals=React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE, prev=internals.H
    try{internals.H=hooks;tree=Component(props)}finally{internals.H=prev}return tree}
  function find(predicate){function walk(n){if(!n||typeof n!=='object')return;if(Array.isArray(n))return n.map(walk).find(Boolean);return predicate(n)?n:walk(n.props?.children)}
    const found=walk(tree);assert.ok(found,'expected rendered control');return found}
  render();return {render,find,async flush(){while(effects.length)effects.shift()();await new Promise(setImmediate);render()}}
}
