// Appwrite's Node 16.0 predates the two built-ins used by the shared historical
// price readers and ledger. Install only missing methods before importing them.
if (!Object.hasOwn) {
  Object.defineProperty(Object, 'hasOwn', {
    configurable:true, writable:true, value:Function.call.bind(Object.prototype.hasOwnProperty),
  })
}
if (!Array.prototype.at) {
  Object.defineProperty(Array.prototype, 'at', {
    configurable:true, writable:true,
    value(index) {
      const offset = Math.trunc(Number(index)) || 0
      const i = offset < 0 ? this.length + offset : offset
      return i < 0 || i >= this.length ? undefined : this[i]
    },
  })
}
