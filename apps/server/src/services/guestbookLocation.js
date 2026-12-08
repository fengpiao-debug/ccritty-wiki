import { isIP, isIPv4 } from 'node:net'
import { IP2Region } from 'ip2region/node'

let database

export function normalizeGuestbookIp(address) {
  if (!isIP(address)) return null
  const literal = address.split('%')[0]
  const mapped = literal.toLowerCase().startsWith('::ffff:') ? literal.slice(7) : ''
  return isIPv4(mapped) ? mapped : literal
}

export async function guestbookIpLocation(address) {
  if (!isIP(address)) return null
  database ??= IP2Region.open({ mappedIPv6: 'ipv4' }).catch(error => {
    console.warn('[guestbook] 无法加载 IP 属地数据库:', error.message)
    return null
  })
  const result = (await database)?.lookup(address)
  const regions = result?.subdivisions?.map(place => place.name) ?? []
  const places = [result?.country?.name, ...regions, result?.city?.name]
  return [...new Set(places.filter(Boolean))].join(' / ') || null
}
