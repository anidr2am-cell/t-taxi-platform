const Joi = require('joi');
const { randomUUID } = require('node:crypto');
const AppError = require('../utils/AppError');
const { parseServiceDateTimeToMs } = require('../utils/serviceDateTime.util');
const date = Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).custom((v,h) => {
  const d = new Date(v+'T00:00:00Z');
  return v>='0001-01-01' && Number.isFinite(d.getTime()) && d.toISOString().slice(0,10)===v ? v : h.error('any.invalid');
});
const schema = Joi.object({
  revision: Joi.number().integer().min(0).max(1000000000).required(),
  periods: Joi.array().max(30).items(Joi.object({
    id: Joi.string().uuid().optional(), startDate:date.required(), endDate:date.required(), active:Joi.boolean().strict().required(),
    vehicleAmounts:Joi.object().pattern(/^[A-Z][A-Z0-9_]{0,29}$/,Joi.number().strict().min(0).max(1000000).precision(2)).min(1).required(),
  })).required(),
});
function validateConfig(input) {
  const {error,value}=schema.validate(input,{convert:false,abortEarly:false});
  const invalid=message=>{throw new AppError(message,{statusCode:400,errorCode:'SPECIAL_PERIOD_INVALID'});};
  if(error) invalid('Check dates and non-negative vehicle amounts.');
  const ids=new Set();
  for(const p of value.periods){
    if(p.startDate>p.endDate) invalid('End date must be on or after start date.');
    if(p.id && ids.has(p.id)) invalid('Duplicate period.');if(p.id)ids.add(p.id);
  }
  const active=value.periods.filter(p=>p.active).sort((a,b)=>a.startDate.localeCompare(b.startDate));
  for(let i=1;i<active.length;i++) if(active[i].startDate<=active[i-1].endDate) invalid('Active periods overlap, including their start and end dates.');
  if(Buffer.byteLength(JSON.stringify(value),'utf8')>60000) invalid('Too many period settings.');
  return value;
}
class SpecialPeriodSurchargeService {
  constructor(repository,vehicles){this.repository=repository;this.vehicles=vehicles;}
  async get(){
    const [config,types]=await Promise.all([this.repository.read(),this.vehicles.findActiveTypesOrdered()]);
    validateConfig(config);
    return {...config,vehicleTypes:types.map(t=>({code:t.code,name:t.name})),currency:'THB',timeZone:'Asia/Bangkok'};
  }
  async save(input,userId){
    const value=validateConfig(input),types=await this.vehicles.findActiveTypesOrdered();
    const codes=new Set(types.map(t=>t.code));
    for(const p of value.periods)for(const code of Object.keys(p.vehicleAmounts))if(!codes.has(code)){
      throw new AppError('Vehicle type is no longer active. Reload settings.',{statusCode:400,errorCode:'SPECIAL_PERIOD_VEHICLE'});
    }
    await this.repository.save(value.revision,value.periods.map(p=>({...p,id:p.id??randomUUID()})),userId);
    return this.get();
  }
  async charge(scheduledAt,vehicleCode,count=1,currency='THB'){
    if(!scheduledAt || !vehicleCode)return null;
    const ms=parseServiceDateTimeToMs(scheduledAt);
    if(ms==null)throw new AppError('Invalid pickup time',{statusCode:400,errorCode:'VALIDATION_ERROR'});
    const day=new Date(ms+7*60*60*1000).toISOString().slice(0,10);
    const config=validateConfig(await this.repository.read());
    const period=config.periods.find(p=>p.active&&p.startDate<=day&&day<=p.endDate);
    const price=period?.vehicleAmounts[vehicleCode]??0;
    if(!price)return null;
    if(currency!=='THB')throw new AppError('Special-period surcharges require THB fares',{statusCode:422,errorCode:'INQUIRY_REQUIRED'});
    if(!Number.isSafeInteger(count)||count<1)throw new AppError('Invalid vehicle count',{statusCode:400,errorCode:'VALIDATION_ERROR'});
    return {chargeType:'SEASON_SURCHARGE',description:`Special period surcharge (${period.startDate} ~ ${period.endDate})`,
      quantity:count,unitPrice:price,amount:Math.round(price*count*100)/100,referenceType:'SPECIAL_PERIOD',referenceId:null};
  }
}
function assertSurchargeAcknowledged(pricing,expected){
  const actual=Math.round((pricing.chargeItems??[]).filter(i=>i.chargeType==='SEASON_SURCHARGE').reduce((s,i)=>s+Number(i.amount),0)*100)/100;
  if((actual>0||expected!=null) && expected!==actual)throw new AppError('Surcharge changed. Review the updated fare before booking.',{statusCode:409,errorCode:'SPECIAL_PERIOD_PRICE_CHANGED'});
}
module.exports={SpecialPeriodSurchargeService,validateConfig,assertSurchargeAcknowledged};
