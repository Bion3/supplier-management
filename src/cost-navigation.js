export const pricePages=Object.freeze({
 '/fcl-rail.html':'整柜铁路运费',
 '/rail-rates.html':'拼箱铁路运费',
 '/rates.html':'国内拼箱干线',
 '/pickup-rates.html':'本地提货费',
 '/trucking.html':'整柜拖车费',
 '/container-rental.html':'集装箱租箱费',
 '/overseas-delivery.html':'境外配送成本'
});

export const priceSectionName=path=>Object.hasOwn(pricePages,path)?pricePages[path]:null;
