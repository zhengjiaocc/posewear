import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { Readable } from 'node:stream';

const blocked = new net.BlockList();
for (const [ip,bits] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],
  ['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.168.0.0',16],
  ['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',4],['240.0.0.0',4]]) blocked.addSubnet(ip,bits);
export function publicAddress(address) {
  if(net.isIPv4(address)) return !blocked.check(address);
  // Only global unicast IPv6; reject mapped IPv4, local, transition and documentation ranges.
  return net.isIPv6(address) && /^[23][0-9a-f]{3}:/i.test(address)
    && !/^(?:2001:(?:0:|db8:)|2002:)/i.test(address);
}

// Pin the validated DNS result for the connection so a custom gateway cannot reach this server's LAN.
export async function publicFetch(target, options={}) {
  const url = new URL(target);
  const hostname = url.hostname.replace(/^\[|\]$/g,'');
  const addresses = net.isIP(hostname) ? [{address:hostname,family:net.isIP(hostname)}] : await dns.lookup(hostname,{all:true});
  if(!addresses.length || addresses.some(x=>!publicAddress(x.address))) throw new Error('Private target denied');
  const pinned = addresses.find(x=>x.family===4)||addresses[0];
  const headers = Object.fromEntries(new Headers(options.headers));
  headers['accept-encoding'] = 'identity';
  return new Promise((resolve,reject)=>{
    const request = (url.protocol==='https:'?https:http).request(url,{
      method:options.method||'GET',headers,agent:false,
      lookup:(_name,opts,callback)=>callback(null,opts?.all?[pinned]:pinned.address,opts?.all?undefined:pinned.family),
    },response=>{
      const responseHeaders = new Headers();
      for(const [name,value] of Object.entries(response.headers)) if(value!==undefined) responseHeaders.set(name,Array.isArray(value)?value.join(', '):value);
      const status = response.statusCode;
      if([204,205,304].includes(status)) {response.resume();resolve(new Response(null,{status,headers:responseHeaders}));}
      else resolve(new Response(Readable.toWeb(response),{status,headers:responseHeaders}));
    });
    const timer = setTimeout(()=>request.destroy(new Error('Upstream timeout')),options.timeoutMs||180000);
    timer.unref();
    request.on('close',()=>clearTimeout(timer));
    request.on('error',reject);
    if(options.body) {
      const input = Readable.fromWeb(options.body);
      input.on('error',error=>request.destroy(error));
      request.on('close',()=>input.destroy());
      input.pipe(request);
    } else request.end();
  });
}
