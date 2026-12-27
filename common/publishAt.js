"use strict";

/**
 * 公開日時の読み方と、入れてよい日時かの判定（1.5.0）。画面にも chrome の API にも触らない。
 *
 * 3サイトとも日本時間なので、**比べるのも組み立てるのも日本時間だけ**で行う。PC の時計の地域が日本でなくても
 * 入る時刻が変わらないよう、地域に頼る読み方（getHours など）は使わない（test/publishAt.test.js が見張る）。
 * いまの時刻は引数で受け取る。文言はここでは作らない（common/messages.js）。
 */
(function (global) {
  const 分 = 60 * 1000;
  const 日 = 24 * 60 * 分;
  const 時差 = 9 * 60 * 分;
  /** これより近い日時は入れない（確かめている間に過ぎるため） */
  const TOO_SOON_MINUTES = 5;
  const 曜日 = ["日", "月", "火", "水", "木", "金", "土"];
  const 二桁 = (n) => String(n).padStart(2, "0");

  /** 年月日と時・分から日時を作る。無い日付・時刻なら null */
  function 作る(year, month, day, hour, minute) {
    if (![year, month, day, hour, minute].every(Number.isInteger) || year < 1000 || hour > 23 || minute > 59) {
      return null;
    }
    const 日本 = new Date(Date.UTC(year, month - 1, day, hour, minute));
    if (日本.getUTCFullYear() !== year || 日本.getUTCMonth() !== month - 1 || 日本.getUTCDate() !== day) {
      return null;
    }
    return { year, month, day, hour, minute, time: 日本.getTime() - 時差 };
  }

  /** 絶対の時刻から、日本時間の日時を作る */
  function 日本の日時(time) {
    const d = new Date(time + 時差);
    return 作る(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes());
  }

  /**
   * コピーされた公開日時を読む。形は `YYYY-MM-DDTHH:MM+09:00` だけ。
   * @returns {{year:number, month:number, day:number, hour:number, minute:number, time:number}|null}
   */
  function parsePublishAt(value) {
    // $ は終わりの改行の前にも当たるので、字数でも確かめる
    const m = typeof value === "string" && value.length === 22 && /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})\+09:00$/.exec(value);
    return m ? 作る(...m.slice(1).map(Number)) : null;
  }

  /** サイトの欄に入れる形 */
  function formatsOf(d) {
    const 年月日 = [d.year, 二桁(d.month), 二桁(d.day)];
    const time = `${二桁(d.hour)}:${二桁(d.minute)}`;
    const isoDate = 年月日.join("-");
    return { isoDate, slashDate: 年月日.join("/"), time, dateTime: `${isoDate} ${time}:00` };
  }

  /**
   * 欄に入っている日時を読む（比べるためと、作者に確かめるため）。日付だけの欄は、時と分を別に渡す。
   * @returns {object|null} 読めなければ null
   */
  function fromFields(date, hour, minute) {
    const m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?: (\d{1,2}):(\d{2})(?::\d{2})?)?$/.exec(String(date || "").trim());
    if (!m) {
      return null;
    }
    const 時 = m[4] !== undefined ? m[4] : String(hour === undefined ? "" : hour).trim();
    const 分の字 = m[5] !== undefined ? m[5] : String(minute === undefined ? "" : minute).trim();
    if (!/^\d{1,2}$/.test(時) || !/^\d{1,2}$/.test(分の字)) {
      return null;
    }
    return 作る(Number(m[1]), Number(m[2]), Number(m[3]), Number(時), Number(分の字));
  }

  /**
   * 入れてよい日時か。
   * @param {object} d parsePublishAt の結果
   * @param {Date} now いま
   * @param {{stepMinutes?:number, maxDays?:number, maxDate?:string}} [rule] 刻み・何日先まで・いつまで（欄の max）
   * @returns {{ok:true}|{ok:false, reason:"past"|"soon"|"step"|"too-far", stepMinutes?:number, lastDate?:string}}
   */
  function checkPublishAt(d, now, rule) {
    const 決まり = rule || {};
    const いま = now.getTime();
    if (d.time <= いま) {
      return { ok: false, reason: "past" };
    }
    if (d.time <= いま + TOO_SOON_MINUTES * 分) {
      return { ok: false, reason: "soon" };
    }
    if (決まり.stepMinutes > 1 && d.minute % 決まり.stepMinutes !== 0) {
      return { ok: false, reason: "step", stepMinutes: 決まり.stepMinutes };
    }
    const 上限たち = [];
    if (Number.isInteger(決まり.maxDays)) {
      上限たち.push(formatsOf(日本の日時(いま + 決まり.maxDays * 日)).isoDate);
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(決まり.maxDate || ""))) {
      上限たち.push(決まり.maxDate);
    }
    const lastDate = 上限たち.sort()[0];
    if (lastDate !== undefined && formatsOf(d).isoDate > lastDate) {
      return { ok: false, reason: "too-far", lastDate };
    }
    return { ok: true };
  }

  /**
   * カクヨムが初めから入れる値か。1時間より先で最初のちょうどの時刻が入る（2026-12-27 21:36 に 23:00 だった）。
   * 画面を開いてから時がまたぐこともあるので、それより前のちょうどの時刻も同じに扱う
   */
  function isUntouchedNextHour(d, now) {
    return d.minute === 0 && d.time < now.getTime() + 120 * 分;
  }

  /** 画面に出す字。「12月28日（月）18:00」。今年でなければ年も付ける */
  function labelOf(d, now) {
    const 年 = 日本の日時(now.getTime()).year === d.year ? "" : `${d.year}年`;
    const 曜 = 曜日[new Date(d.time + 時差).getUTCDay()];
    return `${年}${d.month}月${d.day}日（${曜}）${formatsOf(d).time}`;
  }

  /** 日付の字（YYYY-MM-DD）を画面に出す字にする。「2027年5月6日」 */
  function dateLabel(isoDate) {
    const [年, 月, 日付] = isoDate.split("-").map(Number);
    return `${年}年${月}月${日付}日`;
  }

  const api = { TOO_SOON_MINUTES, parsePublishAt, formatsOf, fromFields, checkPublishAt, isUntouchedNextHour, labelOf, dateLabel };

  if (typeof module !== "undefined" && typeof module.exports !== "undefined") {
    module.exports = api;
  }
  global.NPHPublishAt = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
