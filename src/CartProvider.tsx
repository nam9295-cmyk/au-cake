import {createContext,useCallback,useContext,useEffect,useLayoutEffect,useMemo,useState,useSyncExternalStore,type PropsWithChildren} from 'react'
import {RENEWAL_OFFERS} from '../appwrite-functions/reservation-api/src/au-renewal.js'
import {isHalloweenMeringue} from '../appwrite-functions/reservation-api/src/au-renewal-catalog.js'
import {useHalloweenAvailability} from './lib/use-halloween-availability'
import {marketConfig} from './lib/market'
import {getCartTotalQuantity,type CartLine} from './lib/cart'
import type {CakeDetailSelection} from './lib/cake-detail'
import type {RenewalSelection} from '../appwrite-functions/reservation-api/src/au-renewal.js'
import {useCustomerAccount} from './lib/customer-account-context'
import {CUSTOMER_AUTH_CHANGED_EVENT,CUSTOMER_AUTH_NOTICE_KEY} from './lib/customer-account-config'
import {CART_EVENT_PREFIX,createCustomerCartStore,customerCartOwner,type CartOwner,type CartAction,type CartStorage} from './lib/customer-cart-storage'

type CartContextValue={
 owner:CartOwner|null;checkoutOwner:CartOwner;ready:boolean;isCurrent:()=>boolean;canImportGuest:boolean;guestAlreadyImported:boolean;guestItemCount:number;guestSignature:string;importGuest:()=>void;storageError:boolean;changedInAnotherTab:boolean
 giftBoxAddedOnSale:boolean
 cakeReselectionLines:readonly RenewalSelection[]
 almondReselectionLines:readonly RenewalSelection[]
 paveReselectionLines:readonly RenewalSelection[];acknowledgePaveReselection:()=>void
 mochiReselectionRequired:boolean;acknowledgeMochiReselection:()=>void
 replaceRenewal:(id:string,lines:RenewalSelection[])=>boolean;renewalLines:readonly RenewalSelection[]
 addRenewal:(lines:RenewalSelection[])=>Promise<readonly RenewalSelection[]|null>;removeRenewal:(id:string)=>void;updateRenewal:(id:string,quantity:number)=>void
 removeRenewalSubmitted:(lines:readonly RenewalSelection[])=>void;clearRenewal:()=>void
 lines:readonly CartLine[];itemCount:number;add:(selection:CakeDetailSelection)=>void
 update:(lineKey:string,quantity:number)=>void;remove:(lineKey:string)=>void;removeSubmitted:(lines:readonly CartLine[])=>void;clear:()=>void
}
const CartContext=createContext<CartContextValue|null>(null)
function getBrowserStorage():CartStorage {
 if(typeof window!=='undefined')try{return window.localStorage}catch{
  // AU's View bag link loads another document. Memory cannot survive that trip.
  if(marketConfig.market==='AU')return {getItem:()=>null,setItem:()=>{throw Error('CART_STORAGE_UNAVAILABLE')}}
 }
 const data=new Map<string,string>()
 return {get length(){return data.size},key:i=>[...data.keys()][i]??null,getItem:k=>data.get(k)??null,setItem:(k,v)=>{data.set(k,v)}}
}
export function CartProvider({children}:PropsWithChildren){
 const customer=useCustomerAccount(),owner=customerCartOwner(customer.state,customer.enabled)
 const [store]=useState(()=>createCustomerCartStore({storage:getBrowserStorage(),owner,authFence:customer.enabled}))
 const snapshot=useSyncExternalStore(store.subscribe,store.getSnapshot,store.getSnapshot)
 useLayoutEffect(()=>{
  const status=customer.state.status
  store.selectOwner(owner,customer.enabled,status==='checking'||(status!=='unavailable'&&owner!==null))
 },[store,owner,customer.enabled,customer.state])
 useEffect(()=>{
  const changed=()=>{if(customer.enabled)store.suspend()}
  const stored=(event:StorageEvent)=>{if(event.key===CUSTOMER_AUTH_NOTICE_KEY)changed();else if(event.key===null||event.key.startsWith(CART_EVENT_PREFIX)||event.key.startsWith('verygood-au-'))store.refresh()}
  window.addEventListener(CUSTOMER_AUTH_CHANGED_EVENT,changed);window.addEventListener('storage',stored)
  return ()=>{window.removeEventListener(CUSTOMER_AUTH_CHANGED_EVENT,changed);window.removeEventListener('storage',stored)}
 },[store,customer.enabled])
 const ready=owner!==null&&snapshot.owner===owner&&snapshot.ready
 const ticket=useMemo(()=>({notice:store.ticket().notice,owner:snapshot.owner,epoch:snapshot.epoch}),[store,snapshot.epoch,snapshot.owner])
 const commit=useCallback((action:CartAction)=>ready&&ticket.owner===owner&&store.mutate(ticket,action),[ready,ticket,owner,store])
 const isCurrent=useCallback(()=>ready&&ticket.owner===owner&&store.isCurrent(ticket),[ready,ticket,owner,store])
 const checkoutOwner=customer.state.status==='checking'&&customer.state.previousIdentity?customerCartOwner({status:'authenticated',identity:customer.state.previousIdentity},customer.enabled)||'guest':owner||'guest'
 const lines=useMemo(()=>ready?snapshot.lines:[],[ready,snapshot.lines])
 const renewalLines=useMemo(()=>ready&&marketConfig.market==='AU'?snapshot.renewalLines:[],[ready,snapshot.renewalLines])
 const add=useCallback((selection:CakeDetailSelection)=>commit({type:'legacy-add',selection}),[commit])
 const update=useCallback((key:string,quantity:number)=>commit({type:'legacy-update',key,quantity}),[commit])
 const remove=useCallback((key:string)=>commit({type:'legacy-remove',key}),[commit])
 const removeSubmitted=useCallback((submitted:readonly CartLine[])=>commit({type:'legacy-submitted',lines:submitted}),[commit])
 const clear=useCallback(()=>commit({type:'legacy-clear'}),[commit])
 const addRenewal=useCallback((incoming:RenewalSelection[])=>{
  const initial=customer.state.status==='checking'&&!customer.state.previousIdentity&&ticket.owner===null
  if(!ready&&!initial)return Promise.resolve(null)
  return store.addRenewal(ticket,incoming)
 },[customer.state,ready,store,ticket])
 const replaceRenewal=useCallback((id:string,incoming:RenewalSelection[])=>commit({type:'renewal-replace',id,lines:incoming}),[commit])
 const removeRenewal=useCallback((id:string)=>commit({type:'renewal-remove',id}),[commit])
 const updateRenewal=useCallback((id:string,quantity:number)=>commit({type:'renewal-update',id,quantity}),[commit])
 const removeRenewalSubmitted=useCallback((submitted:readonly RenewalSelection[])=>commit({type:'renewal-submitted',lines:submitted}),[commit])
 const clearRenewal=useCallback(()=>commit({type:'renewal-clear'}),[commit])
 const acknowledgePaveReselection=useCallback(()=>commit({type:'acknowledge-pave'}),[commit])
 const acknowledgeMochiReselection=useCallback(()=>commit({type:'acknowledge-mochi'}),[commit])
 const importGuest=useCallback(()=>commit({type:'import-guest'}),[commit])
 const halloweenOpen=useHalloweenAvailability()
 const itemCount=marketConfig.market==='AU'
  ? renewalLines.reduce((count,line)=>{
    const offer=RENEWAL_OFFERS[line.offerId]
    if (!offer || offer.provisional || (!halloweenOpen && isHalloweenMeringue(line.offerId))) return count
    return count + line.quantity
   },0)
  : getCartTotalQuantity(lines)
 const value=useMemo<CartContextValue>(()=>({owner:ready?owner:null,checkoutOwner,ready,isCurrent,canImportGuest:ready&&snapshot.canImportGuest,guestAlreadyImported:ready&&snapshot.guestAlreadyImported,guestItemCount:ready?snapshot.guestItemCount:0,guestSignature:ready?snapshot.guestSignature:'',importGuest,storageError:snapshot.storageError,changedInAnotherTab:snapshot.changedInAnotherTab,
  cakeReselectionLines:ready&&marketConfig.market==='AU'?snapshot.cakeReselectionLines:[],
  giftBoxAddedOnSale:ready&&snapshot.giftBoxAddedOnSale,almondReselectionLines:ready?snapshot.almondReselectionLines:[],paveReselectionLines:ready?snapshot.paveReselectionLines:[],acknowledgePaveReselection,mochiReselectionRequired:ready&&snapshot.mochiReselectionRequired,acknowledgeMochiReselection,replaceRenewal,renewalLines,addRenewal,removeRenewal,updateRenewal,clearRenewal,removeRenewalSubmitted,
  lines,itemCount,add,update,remove,removeSubmitted,clear}),[ready,owner,checkoutOwner,isCurrent,snapshot.canImportGuest,snapshot.guestAlreadyImported,snapshot.guestItemCount,snapshot.guestSignature,snapshot.storageError,snapshot.changedInAnotherTab,snapshot.mochiReselectionRequired,snapshot.giftBoxAddedOnSale,snapshot.cakeReselectionLines,snapshot.almondReselectionLines,snapshot.paveReselectionLines,acknowledgePaveReselection,importGuest,acknowledgeMochiReselection,replaceRenewal,renewalLines,addRenewal,removeRenewal,updateRenewal,clearRenewal,removeRenewalSubmitted,lines,itemCount,add,update,remove,removeSubmitted,clear])
 return <CartContext.Provider value={value}>{children}</CartContext.Provider>
}
// eslint-disable-next-line react-refresh/only-export-components
export function useCart(){const context=useContext(CartContext);if(!context)throw Error('useCart must be used within CartProvider');return context}
// eslint-disable-next-line react-refresh/only-export-components
export function useOptionalCart(){return useContext(CartContext)}
