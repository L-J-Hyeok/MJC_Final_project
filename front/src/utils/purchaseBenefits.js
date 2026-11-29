const koreanDateFormatter = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
})

export function koreaDate(date = new Date()) {
  return koreanDateFormatter.format(date)
}

export function visibleBenefits(offers, today) {
  return offers.flatMap(offer => {
    if (!offer.purchase) return [{ ...offer, state: 'program' }]
    if (today >= offer.purchase.start && today <= offer.purchase.end) {
      return [{ ...offer, state: 'purchase' }]
    }
    if (today > offer.purchase.end && offer.claim && today >= offer.claim.start && today <= offer.claim.end) {
      return [{ ...offer, state: 'claim' }]
    }
    return []
  })
}

export function formatBenefitDate(date) {
  return date.replaceAll('-', '.')
}
