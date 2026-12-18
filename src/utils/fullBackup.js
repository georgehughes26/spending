import { supabase } from '../lib/supabaseClient'

const TABLES = [
  'users', 'monthly_entries', 'weekly_spending', 'fixed_costs', 'savings_pots', 'spending_categories',
  'resale_items', 'resale_general_costs', 'resale_mileage', 'resale_hours', 'bets', 'payments', 'payment_rules', 'live_balances', 'money_sync', 'house_plan',
  'health_settings', 'health_days', 'health_workouts', 'health_exercises', 'health_lifts', 'health_sync',
]
const PAGE = 1000

async function everyRow(table) {
  const columns = table === 'users' ? 'id, name, onboarded, resale_access, running_access' : '*'
  const rows = []
  for (;;) {
    const { data, error } = await supabase.from(table).select(columns).range(rows.length, rows.length + PAGE - 1)
    if (error) throw new Error(`Couldn't back up ${table.replaceAll('_', ' ')}: ${error.message}`)
    rows.push(...data)
    if (data.length < PAGE) return rows
  }
}

// One file holding everything in the app, enough to put it all back.
export async function downloadFullBackup() {
  const tables = {}
  for (const table of TABLES) tables[table] = await everyRow(table)
  const made = new Date().toISOString()
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([JSON.stringify({ made, tables })], { type: 'application/json' }))
  link.download = `george-backup-${made.slice(0, 10)}.json`
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10000)
  return Object.values(tables).reduce((t, rows) => t + rows.length, 0)
}
