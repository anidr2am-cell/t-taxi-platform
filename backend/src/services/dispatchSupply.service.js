'use strict';
const {randomBytes}=require('node:crypto');
const {observeFinal,multiSnapshot}=require('./dispatchV2.service');
const {acquire,coverage}=require('../repositories/dispatchSupply.repository');
const opaque=()=>randomBytes(16).toString('hex');

function supply({writer,writers,connect,warn=()=>{}}){
  if(!Array.isArray(writers)||!writers.includes(writer)||writers.some(w=>!/^[a-f0-9]{32}$/.test(w))||
    writers.length!==new Set(writers).size)throw Error('invalid dispatch roster');
  let db,stream,closed=false,gap=false,pending=0,tail=Promise.resolve();
  function invalidate(){
    if(!gap)warn('Dispatch coverage incomplete');
    gap=true;
  }
  function enqueue(fn){
    const task=tail.then(fn);
    tail=task.catch(invalidate);
    return task;
  }
  async function heartbeat(){
    if(closed)return;
    try{
      if(!stream){
        db=await connect();
        db.on('error',invalidate);
        stream=await acquire(db,writer);
      }
      await stream.pulse(gap);
    }catch{
      invalidate();
      db?.destroy();
      stream=db=null;
    }
  }
  const ready=enqueue(heartbeat);
  let pulsing=false;
  const timer=setInterval(()=>{
    if(closed||pulsing)return;
    pulsing=true;
    enqueue(heartbeat).finally(()=>{pulsing=false;});
  },5000);
  timer.unref();
  async function limited(fn,ms){
    if(closed||pending>=8)throw Error('dispatch journal unavailable');
    pending++;
    let timeout;
    const deadline=performance.now()+ms;
    const task=enqueue(()=>{
      if(!stream)throw Error("dispatch journal offline");
      if(performance.now()>=deadline)throw Error('stale journal task');
      return fn(stream);
    }).finally(()=>{pending--;});
    try{
      return await Promise.race([task,new Promise((_,reject)=>{
        timeout=setTimeout(()=>reject(Error('dispatch journal deadline')),ms);
      })]);
    }finally{clearTimeout(timeout);}
  }
  return {
    ready,
    async dispatch(_ignored,run){
      let op;
      try{op=opaque();await limited(s=>s.reserve(op),100);}
      catch{invalidate();return run();}
      const ledger={outcome:(...args)=>limited(s=>s.outcome(...args),150)};
      return observeFinal({operationId:op,run,ledger,invalidate});
    },
    async snapshot(reader,offset,input,end=Date.now()){
      end=Math.floor(end/1000)*1000;
      let proof={};
      try{proof=await coverage(reader,writers,end);}catch{invalidate();}
      return multiSnapshot(reader,offset,{...input,coverage:{...proof,
        outcomesComplete:!gap,incidentsComplete:input?.coverage?.incidentsComplete===true}},end);
    },
    async close(){
      closed=true;
      clearInterval(timer);
      await enqueue(async()=>{
        try{await stream?.pulse(gap,false);}finally{db?.destroy();stream=db=null;}
      });
    }
  };
}
function install(app,config,logger){
  if(!config.enabled)return;
  try{
    if(!config.db?.user||!config.db.password)throw Error("missing dedicated credentials");
    const feed=supply({...config,warn:msg=>logger.warn(msg),connect:()=>require('mysql2/promise').createConnection(config.db)});
    app.locals.dispatchMetrics=feed;
    return feed;
  }catch{logger.warn('Dispatch supply disabled: invalid configuration');}
}
module.exports={supply,install};
