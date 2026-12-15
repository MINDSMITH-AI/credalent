export const options = { vus: 50, duration: '5m', thresholds: { http_req_duration: ['p(95)<2000'] } };
export default function () {
  check(http.post(`${BASE}/servers`, body), { created: (r) => r.status === 201 });
}
