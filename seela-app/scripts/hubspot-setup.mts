// Crée dans HubSpot les propriétés que la synchro des dossiers remplit (lib/hubspot.ts).
// Rejouable : ce qui existe déjà est ignoré. À lancer une fois par portail HubSpot (et après l'ajout d'une propriété).
//
// HUBSPOT_ACCESS_TOKEN=… node --experimental-strip-types scripts/hubspot-setup.mts
import { HUBSPOT_CUSTOM_PROPERTIES, HUBSPOT_GROUPS } from '../lib/hubspot-properties.ts'

const token = process.env.HUBSPOT_ACCESS_TOKEN
if (!token) {
  console.error('HUBSPOT_ACCESS_TOKEN manquant.')
  process.exit(1)
}

async function post(path: string, body: unknown): Promise<'créé' | 'existe déjà'> {
  const res = await fetch(`https://api.hubapi.com${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (res.ok) return 'créé'
  if (res.status === 409) return 'existe déjà'
  throw new Error(`${path} → ${res.status} ${await res.text()}`)
}

for (const [objectType, properties] of Object.entries(HUBSPOT_CUSTOM_PROPERTIES)) {
  for (const p of properties) {
    const type = p.type ?? 'string'
    const status = await post(`/crm/v3/properties/${objectType}`, {
      name: p.name, label: p.label, groupName: HUBSPOT_GROUPS[objectType as keyof typeof HUBSPOT_GROUPS], type,
      fieldType: type === 'number' ? 'number' : type === 'enumeration' ? 'select' : 'text',
      ...(p.options ? { options: p.options.map((v, i) => ({ label: v[0].toUpperCase() + v.slice(1), value: v, displayOrder: i })) } : {}),
    })
    console.log(`${objectType} / ${p.name} : ${status}`)
  }
}
