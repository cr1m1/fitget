// A made-up year of data for one person, in the form fitget.js stores on the phone.
// The same day always gives the same numbers.

function sampleHistory(today, length = 400) {
  let seed = 7;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const noise = (size) => (random() + random() + random() - 1.5) * size;
  const day = (offset) => new Date(Date.parse(today) + offset * 86400000).toISOString().slice(0, 10);
  const types = {};
  const put = (type, offset, value) => { (types[type] ??= {})[day(offset)] = value; };
  const round = (v, d = 0) => Math.round(v * 10 ** d) / 10 ** d;
  let weight = 79.5;
  let fitness = 0;

  for (let i = -length; i <= 0; i++) {
    const weekday = new Date(`${day(i)}T12:00Z`).getUTCDay();
    const weekend = weekday === 0 || weekday === 6;
    const season = Math.sin((i / 365) * 2 * Math.PI);
    const partOfDay = i === 0 ? 0.62 : 1;
    const trains = [1, 3, 6].includes(weekday) && random() > 0.2;
    fitness = 0.97 * fitness + (trains ? 0.04 : 0);

    const steps = Math.max(1800, (7800 + 1200 * season + (trains ? 2600 : 0) - (weekend ? 900 : 0) + noise(3600)) * partOfDay);
    const zone = Math.max(0, ((trains ? 46 : 9) + noise(16)) * partOfDay);
    const asleep = Math.max(270, 420 + (weekend ? 40 : 0) + (steps > 9000 ? 14 : 0) + noise(70));
    const awake = Math.max(12, 34 + noise(22));
    const deep = asleep * (0.18 + noise(0.05));
    const rem = asleep * (0.22 + noise(0.05));
    const end = 435 + (weekend ? 55 : 0) + noise(40);
    const strain = noise(1) - (asleep - 420) / 120;

    put("sleep", i, { asleep: round(asleep), deep: round(deep), rem: round(rem), light: round(asleep) - round(deep) - round(rem), awake: round(awake), start: round(end - asleep - awake), end: round(end), longest: round(asleep) });
    put("daily-heart-rate-variability", i, round(41 + 9 * fitness - 3 * strain + noise(6), 1));
    put("daily-resting-heart-rate", i, round(63 - 5 * fitness + 1.4 * strain + noise(1.6)));
    put("daily-respiratory-rate", i, round(14.6 + 0.2 * strain + noise(0.5), 1));
    put("daily-oxygen-saturation", i, round(96.4 + noise(0.9), 1));
    put("daily-sleep-temperature-derivations", i, round(noise(0.5), 1));
    put("daily-vo2-max", i, round(42 + 3 * fitness + noise(0.4), 1));
    put("steps", i, round(steps));
    put("distance", i, round(steps * 0.00074, 2));
    put("floors", i, round(Math.max(0, 9 + noise(9)) * partOfDay));
    put("active-zone-minutes", i, round(zone));
    put("active-minutes", i, round(zone * 1.2 + 6));
    put("sedentary-period", i, round((640 - zone * 2 + noise(90)) * partOfDay));
    const burned = (1980 + steps * 0.05 + zone * 6) * (i === 0 ? 0.66 : 1);
    put("total-calories", i, round(burned));
    put("active-energy-burned", i, round(steps * 0.045 + zone * 5));
    if (i > -240 && (random() > 0.12 || i === 0)) {
      const kcal = (2180 + (weekend ? 260 : 0) + noise(520)) * (i === 0 ? 0.6 : 1);
      const protein = kcal * (0.052 + noise(0.012));
      const fat = kcal * (0.036 + noise(0.008));
      put("nutrition-log", i, { kcal: round(kcal), protein: round(protein), fat: round(fat), carbs: round((kcal - protein * 4 - fat * 9) / 4), fiber: round(22 * partOfDay + noise(9)), sugar: round(48 * partOfDay + noise(24)), sodium: round(2100 * partOfDay + noise(700)), caffeine: round(180 + noise(130)) });
    }
    if (random() > 0.1) put("hydration-log", i, round((1850 + noise(900)) * partOfDay / 50) * 50);
    weight += -0.009 + noise(0.05);
    if (random() > 0.45 || i === 0) put("weight", i, round(weight + noise(0.6), 1));
    if (random() > 0.8 || i === 0) put("body-fat", i, round(19.5 + (weight - 77) * 0.5 + noise(0.6), 1));
    if (trains && i < 0) put("exercise", i, [{ name: { 1: "Strength training", 3: "Run", 6: "Bike ride" }[weekday], minutes: round(44 + noise(24)) }]);
  }
  types.exercise ??= {};
  return Object.fromEntries(Object.entries(types).map(([type, days]) => [type, { since: day(-length), fetchedAt: Date.now(), days }]));
}
