'use strict';

const {AsyncLocalStorage}=require('node:async_hooks');
const transaction=new AsyncLocalStorage();

// No production registration. Only a trusted application initializer may provide
// the producer; the operation identifier must come from trusted middleware,
// never a request header, query parameter or booking number.
function atDispatch(req,res,run) {
  const source=req.app?.locals?.dispatchMetrics;
  if (!source) return run();
  const operationId=res.locals?.dispatchOperationId;
  return transaction.run({committed:false},()=>source.dispatch(operationId,run));
}
function committed() {
  const current=transaction.getStore();
  if (current) current.committed=true;
}
function didCommit() {
  return transaction.getStore()?.committed===true;
}
module.exports={atDispatch,committed,didCommit};
