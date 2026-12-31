// Where each course is drawn on the launch map, [latitude, longitude]. The real ones carry their own position; these are only stand-ins for the fictional ones.
export const STAND_IN = { kirishima: [31.9, 130.83], shiokaze: [34.62, 138.2], wangan: [35.672, 139.822] };
export const TOWN_AT = [35.6812, 139.447];
export const PREFECTURE = {
  sugo: '宮城県', motegi: '栃木県', tsukuba: '茨城県', tsukuba1000: '茨城県', haruna: '群馬県', haruna_up: '群馬県', turnpike: '神奈川県', fuji: '静岡県',
  suzuka: '三重県', suzuka_east: '三重県', okayama: '岡山県', autopolis: '大分県', yaho: '東京都',
};
// The pictures of the ground, in metres of the course's own frame.
export const RELIEF = { haruna: [-2258.62, -2069.67, 5010, 5070], turnpike: [-5985.8, -4536.04, 11130, 9195] };
