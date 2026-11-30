/**
 * Catalog linking: messy listings and the seed catalog part each one IS (by seed key), or null when the
 * catalog does not hold that part. Linking a null case to anything is a wrong link: under no-return,
 * a near miss (RD-M771 linked to RD-M591, an HG50 cassette linked to HG31) is a part that may not fit.
 *
 * Written after the retrieval code. Two retrieval fixes came from it (a full part number beats a shared
 * segment; model numbers inside names like "Triban RC 120"); keep that in mind when reading its scores.
 */
export type CatalogCase = [text: string, expected: string | null];

export const CATALOG_CORPUS: CatalogCase[] = [
  // in the catalog
  ['used shimano altus m310 rear mech', 'rd_m310'],
  ['deore rd m591 sgs 9sp', 'rd_m591'],
  ['tourney ty300 derailleur 7 speed', 'rd_ty300'],
  ['kmc x9 chain silver', 'chain_x9'],
  ['kmc z410 single speed chain', 'chain_z410'],
  ['shimano hg31 8 speed cassette 11-32', 'cs_hg31_1132'],
  ['hg200 9sp cassette 11-36', 'cs_hg200_1136'],
  ['bb un300 68 x 122.5', 'bb_un300_68_1225'],
  ['un300 bottom bracket 73mm 122.5', 'bb_un300_73_1225'],
  ['tektro md-m280 mech disc', 'brake_md_m280'],
  ['shimano mt200 brake lever', 'lever_mt200'],
  ['mt200 caliper hydraulic', 'brake_mt200'],
  ['160 rotor center lock sm-rt10', 'rotor_160_cl'],
  ['180mm rotor 6 bolt', 'rotor_180_6b'],
  ['tyre 38-622', 'tire_38_622'],
  ['700x25c tyre', 'tire_25_622'],
  ['bafang bbs02b 36v 500w', 'du_bbs02'],
  ['giant escape 3 frame', 'frame_escape3'],
  ['trek marlin 5 gen 2 frame', 'frame_marlin5_g2'],
  ['triban rc120 frame', 'frame_rc120'],
  ['altus sl-m315-8r shifter', 'sl_m315_8r'],
  ['nexus 3 grip shifter', 'sl_nexus3'],
  // not in the catalog: any link is wrong
  ['shimano deore xt rd-m771 rear derailleur', null],
  ['sram gx eagle rear derailleur', null],
  ['kmc x8 chain', null],
  ['schwalbe tyre 37-622', null],
  ['shimano hg50 cassette 11-34', null],
  ['tektro hd-m285 brake', null],
  ['deore rear derailleur 10 speed', null],
  ['shimano deore rear mech 9 speed', null], // several 9-speed Deore derailleurs (cage lengths); the name does not say which
];
