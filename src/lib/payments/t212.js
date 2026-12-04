// Reads a Trading 212 card statement (the PDF from the app). Each payment
// starts with its date, time, the card's last 4 digits and its own ID, which
// stops the same payment being added twice.
const ROW = /(\d{4}-\d{2}-)\s?(\d{2})\s(\d{2}:\d{2}:\d{2})\s•+\s?(\d{4})\s(\S+)\s/g
const TYPES = ['ATM Withdrawal', 'Purchase', 'Refund', 'Payout']
const MONEY = /-?£[\d,]+\.\d{2}/g
const FOOTERS = ['The Trading 212 Card is issued', 'The balance on your statement', 'ADDRESS', 'Glossary']
const pounds = (text) => Number(text.replace(/[£,]/g, ''))
const pence = (n) => Math.round(n * 100)

const ukDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' })

function cutFooter(text) {
  const at = Math.min(...FOOTERS.map((f) => text.indexOf(f)).filter((i) => i >= 0), text.length)
  return text.slice(0, at)
}

// The statement's own totals, to check nothing was missed.
function overview(text) {
  const find = (label) => {
    const m = text.match(new RegExp(`${label}\\s(-?£[\\d,]+\\.\\d{2})`))
    return m ? pounds(m[1]) : null
  }
  return { purchases: find('Purchases'), refunds: find('Refunds') }
}

// Returns { payments, problems }. Money spent is a positive amount; money
// coming back (refunds) is negative.
export function readT212Statement(rawText) {
  const text = rawText.replace(/\s+/g, ' ')
  if (!text.includes('Trading 212') || !text.includes('Card transactions')) {
    return { payments: [], problems: ["This doesn't look like a Trading 212 card statement."] }
  }
  const starts = [...text.matchAll(ROW)]
  const payments = []
  const problems = []
  starts.forEach((m, i) => {
    const body = cutFooter(text.slice(m.index + m[0].length, i + 1 < starts.length ? starts[i + 1].index : text.length)).trim()
    const type = TYPES.find((t) => body.startsWith(`${t} `))
    const amounts = body.match(MONEY)
    if (!type || !amounts) {
      problems.push(`Couldn't read the payment on ${m[1]}${m[2]}.`)
      return
    }
    const rest = body.slice(type.length + 1)
    const merchant = rest.slice(0, rest.search(/\s(-?£[\d,]+\.\d{2}|-?[\d,]+\.\d{2}\s[A-Z]{3})\s/)).trim() || type
    const paidAt = `${m[1]}${m[2]}T${m[3]}Z`
    payments.push({
      source: 't212_card',
      source_id: m[5],
      paid_at: paidAt,
      date: ukDate.format(new Date(paidAt)),
      merchant: type === 'ATM Withdrawal' ? `Cash: ${merchant}` : merchant,
      // The last amount is the total in pounds, with any fees.
      amount: -pounds(amounts[amounts.length - 1]),
    })
  })

  const { purchases, refunds } = overview(text)
  const spent = payments.filter((p) => p.amount > 0).reduce((t, p) => t + pence(p.amount), 0)
  const back = payments.filter((p) => p.amount < 0).reduce((t, p) => t - pence(p.amount), 0)
  if (purchases != null && pence(-purchases) !== spent) problems.push("The payments read don't add up to the statement's total, so some may be missing.")
  if (refunds != null && pence(refunds) !== back) problems.push("The refunds read don't add up to the statement's total, so some may be missing.")
  if (!payments.length && !problems.length) problems.push('No card payments were found in this statement.')
  return { payments, problems }
}
