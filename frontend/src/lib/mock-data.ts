/**
 * SAMPLE DATA for the mock backend. Not real advisories.
 * Text is pre-translated here so the demo works in all five languages;
 * the real backend translates with Claude when it receives `lang`.
 */
import type { Geometry, Lang } from "./contract";

type Text = { title: string; summary: string; where: string };
export type MockText = Record<Lang, Text>;

export const TEXT: Record<string, MockText> = {
  wind: {
    en: { title: "Wind advisory", summary: "Gusts up to 55 mph through the San Gorgonio Pass. Driving can be hard for tall vehicles.", where: "Banning to Palm Springs, along I-10" },
    es: { title: "Aviso de viento", summary: "Ráfagas de hasta 55 mph en el paso San Gorgonio. Manejar puede ser difícil para vehículos altos.", where: "De Banning a Palm Springs, por la I-10" },
    vi: { title: "Khuyến cáo gió", summary: "Gió giật tới 55 mph qua đèo San Gorgonio. Xe cao có thể khó lái.", where: "Từ Banning đến Palm Springs, dọc I-10" },
    zh: { title: "大风提示", summary: "圣戈尔戈尼奥山口阵风可达每小时 55 英里。高大车辆驾驶可能困难。", where: "Banning 至 Palm Springs，沿 I-10" },
    ko: { title: "강풍 주의보", summary: "샌고고니오 고개에 최대 시속 55마일의 돌풍. 높은 차량은 운전이 어려울 수 있어요.", where: "Banning에서 Palm Springs까지, I-10 구간" },
  },
  fire_watch: {
    en: { title: "Fire weather watch", summary: "Dry, windy weather may make it easy for fires to start in the mountains tomorrow.", where: "San Bernardino Mountains, 8 miles north of I-10" },
    es: { title: "Vigilancia de clima de incendio", summary: "El clima seco y con viento podría facilitar que empiecen incendios en las montañas mañana.", where: "Montañas de San Bernardino, 8 millas al norte de la I-10" },
    vi: { title: "Theo dõi thời tiết dễ cháy", summary: "Thời tiết khô và gió có thể khiến lửa dễ bùng phát trên núi vào ngày mai.", where: "Dãy núi San Bernardino, cách I-10 8 dặm về phía bắc" },
    zh: { title: "火险天气监视", summary: "明天天气干燥多风，山区可能容易起火。", where: "圣贝纳迪诺山区，I-10 以北 8 英里" },
    ko: { title: "화재 기상 감시", summary: "내일 건조하고 바람이 강해 산지에서 불이 나기 쉬울 수 있어요.", where: "샌버나디노 산맥, I-10에서 북쪽으로 8마일" },
  },
  dust: {
    en: { title: "Blowing dust", summary: "Drivers report low visibility from blowing dust near Whitewater.", where: "Near Whitewater on I-10" },
    es: { title: "Polvo en el aire", summary: "Conductores reportan poca visibilidad por polvo cerca de Whitewater.", where: "Cerca de Whitewater en la I-10" },
    vi: { title: "Bụi bay", summary: "Tài xế báo tầm nhìn kém do bụi gần Whitewater.", where: "Gần Whitewater trên I-10" },
    zh: { title: "扬尘", summary: "司机报告 Whitewater 附近因扬尘能见度低。", where: "I-10 上 Whitewater 附近" },
    ko: { title: "먼지 바람", summary: "Whitewater 근처에서 먼지로 시야가 나쁘다는 운전자 제보.", where: "I-10 Whitewater 근처" },
  },
  flash_flood: {
    en: { title: "Flash flood warning", summary: "Heavy rain over recent burn areas could cause flash floods and mud flows on canyon roads.", where: "Malibu canyons and burn areas in the Santa Monica Mountains" },
    es: { title: "Advertencia de inundación repentina", summary: "La lluvia fuerte sobre zonas quemadas podría causar inundaciones y flujos de lodo en los caminos de los cañones.", where: "Cañones de Malibu y zonas quemadas de las montañas de Santa Mónica" },
    vi: { title: "Cảnh báo lũ quét", summary: "Mưa lớn trên vùng đất bị cháy có thể gây lũ quét và lở bùn trên các đường hẻm núi.", where: "Các hẻm núi Malibu và vùng bị cháy ở núi Santa Monica" },
    zh: { title: "山洪警告", summary: "烧毁地区上空的强降雨可能导致峡谷道路出现山洪和泥石流。", where: "Malibu 峡谷及圣莫尼卡山烧毁地区" },
    ko: { title: "돌발 홍수 경보", summary: "산불 피해 지역에 내리는 폭우로 협곡 도로에 돌발 홍수와 진흙 흐름이 생길 수 있어요.", where: "Malibu 협곡 및 샌타모니카 산맥 산불 피해 지역" },
  },
  surf: {
    en: { title: "High surf advisory", summary: "Large waves and strong rip currents at west-facing beaches.", where: "Malibu beaches" },
    es: { title: "Aviso de oleaje alto", summary: "Olas grandes y corrientes de resaca fuertes en playas que miran al oeste.", where: "Playas de Malibu" },
    vi: { title: "Khuyến cáo sóng lớn", summary: "Sóng lớn và dòng chảy xa bờ mạnh ở các bãi biển hướng tây.", where: "Các bãi biển Malibu" },
    zh: { title: "大浪提示", summary: "朝西的海滩有大浪和强离岸流。", where: "Malibu 海滩" },
    ko: { title: "높은 파도 주의보", summary: "서쪽을 향한 해변에 큰 파도와 강한 이안류.", where: "Malibu 해변" },
  },
  heat: {
    en: { title: "Heat advisory", summary: "Unusually warm afternoons in the low desert. Drink water and limit time in the sun.", where: "Coachella Valley" },
    es: { title: "Aviso de calor", summary: "Tardes más calurosas de lo normal en el desierto bajo. Tome agua y limite el tiempo al sol.", where: "Valle de Coachella" },
    vi: { title: "Khuyến cáo nắng nóng", summary: "Buổi chiều nóng bất thường ở vùng sa mạc thấp. Hãy uống nước và hạn chế ra nắng.", where: "Thung lũng Coachella" },
    zh: { title: "高温提示", summary: "低沙漠地区下午异常炎热。请多喝水，减少日晒时间。", where: "科切拉谷" },
    ko: { title: "폭염 주의보", summary: "저지대 사막의 오후가 평소보다 덥습니다. 물을 마시고 햇볕 아래 있는 시간을 줄이세요.", where: "코첼라 밸리" },
  },
  flood_watch: {
    en: { title: "Flood watch", summary: "Steady rain could cause flooding on low roads and in creeks tomorrow.", where: "Inland Orange County" },
    es: { title: "Vigilancia de inundación", summary: "La lluvia constante podría causar inundaciones en caminos bajos y arroyos mañana.", where: "Interior del condado de Orange" },
    vi: { title: "Theo dõi lũ lụt", summary: "Mưa kéo dài có thể gây ngập ở đường thấp và suối vào ngày mai.", where: "Nội địa Quận Cam" },
    zh: { title: "洪水监视", summary: "明天持续降雨可能导致低洼道路和溪流出现洪水。", where: "橙县内陆" },
    ko: { title: "홍수 감시", summary: "내일 계속되는 비로 낮은 도로와 개울에 홍수가 날 수 있어요.", where: "오렌지 카운티 내륙" },
  },
};

export const EXCERPTS: Record<string, string | null> = {
  wind: "Southwest winds 25 to 35 mph with gusts up to 55 mph.",
  fire_watch: "Gusty winds and low humidity may create critical fire weather conditions.",
  dust: null,
  flash_flood: "Flash flooding and debris flows are expected in and below recent burn areas.",
  surf: "Surf of 6 to 9 feet with local sets to 11 feet. Strong rip currents.",
  heat: "Afternoon high temperatures 92 to 97 degrees.",
  flood_watch: "Flooding caused by excessive rainfall is possible.",
};

export const SUMMARY: Record<string, Record<Lang, string>> = {
  palm: { en: "Wind advisory now. Fire weather watch tomorrow.", es: "Aviso de viento ahora. Vigilancia de clima de incendio mañana.", vi: "Khuyến cáo gió hiện nay. Theo dõi thời tiết dễ cháy vào ngày mai.", zh: "现在有大风提示。明天有火险天气监视。", ko: "지금 강풍 주의보. 내일 화재 기상 감시." },
  malibu: { en: "Flash flood warning until 11 pm tonight.", es: "Advertencia de inundación repentina hasta las 11 pm de hoy.", vi: "Cảnh báo lũ quét đến 11 giờ đêm nay.", zh: "山洪警告持续至今晚 11 点。", ko: "오늘 밤 11시까지 돌발 홍수 경보." },
  clear: { en: "Nothing for today or tomorrow. Enjoy your day!", es: "Nada para hoy ni mañana. ¡Que tenga un buen día!", vi: "Không có gì cho hôm nay và ngày mai. Chúc bạn một ngày tốt lành!", zh: "今天和明天都没有。祝您愉快！", ko: "오늘과 내일 모두 없습니다. 좋은 하루 보내세요!" },
  trip: { en: "1 more advisory in the area around your route.", es: "1 aviso más en la zona alrededor de su ruta.", vi: "Thêm 1 khuyến cáo ở khu vực quanh tuyến đường.", zh: "路线周边地区还有 1 条提示。", ko: "경로 주변 지역에 주의보 1건이 더 있어요." },
};

export const REGION: Record<Lang, { label: string; context: string }> = {
  en: { label: "Southern California", context: "Mostly wind and fire weather, inland." },
  es: { label: "Sur de California", context: "Sobre todo viento y riesgo de incendio, en el interior." },
  vi: { label: "Nam California", context: "Chủ yếu là gió và nguy cơ cháy ở vùng nội địa." },
  zh: { label: "南加州", context: "主要是内陆地区的大风和火险天气。" },
  ko: { label: "남부 캘리포니아", context: "대부분 내륙 지역의 강풍과 화재 기상입니다." },
};

/* Places (lng, lat) */
export const PLACES = {
  la: { label: "Los Angeles, CA", lng: -118.2437, lat: 34.0522 },
  palm: { label: "Palm Springs, CA", lng: -116.5453, lat: 33.8303 },
  malibu: { label: "Malibu, CA", lng: -118.7798, lat: 34.0259 },
  sd: { label: "San Diego, CA", lng: -117.1611, lat: 32.7157 },
};

/* Simplified I-10 corridor, Los Angeles to Palm Springs */
export const ROUTE_LA_PALM: [number, number][] = [
  [-118.2437, 34.0522], [-118.05, 34.06], [-117.75, 34.055], [-117.6, 34.065], [-117.35, 34.07],
  [-117.18, 34.05], [-116.98, 33.93], [-116.876, 33.926], [-116.787, 33.917], [-116.64, 33.92],
  [-116.58, 33.87], [-116.5453, 33.8303],
];

export const GEOMETRY: Record<"windPass" | "sbMountains" | "dustPoint" | "malibuBurn" | "malibuCoast", Geometry> = {
  windPass: { type: "Polygon" as const, coordinates: [[[-116.95, 33.98], [-116.55, 33.98], [-116.45, 33.8], [-116.85, 33.85], [-116.95, 33.98]]] },
  sbMountains: { type: "Polygon" as const, coordinates: [[[-117.3, 34.3], [-116.75, 34.3], [-116.65, 34.12], [-117.25, 34.14], [-117.3, 34.3]]] },
  dustPoint: { type: "Point" as const, coordinates: [-116.64, 33.92] as [number, number] },
  malibuBurn: { type: "Polygon" as const, coordinates: [[[-118.95, 34.12], [-118.62, 34.12], [-118.62, 34.04], [-118.95, 34.05], [-118.95, 34.12]]] },
  malibuCoast: { type: "Polygon" as const, coordinates: [[[-118.95, 34.045], [-118.62, 34.035], [-118.62, 34.018], [-118.95, 34.028], [-118.95, 34.045]]] },
};
