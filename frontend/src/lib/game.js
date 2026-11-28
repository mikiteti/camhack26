// Meme Age copy. Years come from /api/game/age: 16 = perfectly on trend, 100 = the opposite.
// Just for fun: age doesn't change any rewards.

export const MIN_AGE = 16
export const MAX_AGE = 100

export function ageTitle(years) {
  if (years == null) return 'Unborn'
  if (years <= 19) return 'Teen Trendsetter'
  if (years <= 25) return 'Fresh Adult'
  if (years <= 35) return 'Millennial Energy'
  if (years <= 50) return 'Group-Chat Dad'
  if (years <= 64) return 'Facebook Uncle'
  return 'Certified Boomer'
}

export function ageQuip(years) {
  if (years == null) return 'No holdings, no age. Buy something trending to be born.'
  if (years <= 19) return "Peak trend. You probably say “it's giving” unironically."
  if (years <= 25) return 'Still on trend. Mostly.'
  if (years <= 35) return 'Catching trends about a week late.'
  if (years <= 50) return "You just discovered last month's meme."
  if (years <= 64) return 'Forwarding memes with “LOL” in the caption.'
  return 'Prints memes out to show the family.'
}
