// The texts of the Map View. Merged into one table in ../messages.ts.

export const en = {
  "map.switch": "View",
  "map.schedule": "Schedule",
  "map.map": "Map",
  "map.eventsOnMap": "Events on the map",
  "map.fitAll": "Fit all",
  "map.filter": "Days to show",
  "map.allDays": "All days",
  "map.dayLines": "Day lines",
  "map.empty": "No Events with a location yet. Add a location to an Event to see it here.",
  "map.departs": "{name} · departs {time}",
  "map.legendOrder": "Order within the Day",
  "map.legendBacklog": "Backlog",
  "map.legendLine": "The dashed line shows the Day's order only, not a route.",
  "map.fake": "Sample map: set VITE_GOOGLE_MAPS_API_KEY to show Google Maps.",
  "map.loadFailed": "Google Maps could not be loaded.",
  "map.placesFailed": "Some places could not be loaded, so their markers are missing.",
} as const;

export const zh: Record<keyof typeof en, string> = {
  "map.switch": "檢視",
  "map.schedule": "行程",
  "map.map": "地圖",
  "map.eventsOnMap": "地圖上的活動",
  "map.fitAll": "全部顯示",
  "map.filter": "要顯示的天數",
  "map.allDays": "全部天數",
  "map.dayLines": "每日連線",
  "map.empty": "還沒有含地點的活動。為活動加上地點後，就會顯示在這裡。",
  "map.departs": "{name}・{time} 出發",
  "map.legendOrder": "當天的順序",
  "map.legendBacklog": "未決區",
  "map.legendLine": "虛線只表示當天的順序，不是路線。",
  "map.fake": "範例地圖：設定 VITE_GOOGLE_MAPS_API_KEY 即可顯示 Google 地圖。",
  "map.loadFailed": "無法載入 Google 地圖。",
  "map.placesFailed": "部分地點無法載入，所以少了它們的標記。",
};
