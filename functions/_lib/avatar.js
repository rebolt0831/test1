export function avatarFields(user) {
  const base = "https://cdn.discordapp.com"
  const avatar = user.avatar
    ? `${base}/avatars/${user.id}/${user.avatar}.${user.avatar.startsWith("a_") ? "gif" : "png"}?size=128`
    : `${base}/embed/avatars/${Number(user.discriminator) ? Number(user.discriminator) % 5 : Number((BigInt(user.id) >> 22n) % 6n)}.png`
  const plate = user.collectibles?.nameplate
  const nameplate = /^nameplates\/(?:[\w-]+\/)+$/.test(plate?.asset)
    ? { asset: plate.asset, palette: plate.palette } : null
  return { avatar, avatarDecoration: user.avatar_decoration_data?.asset || null, nameplate }
}
