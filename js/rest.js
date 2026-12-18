/**
 * Short and long rests (2024 rules), from the Rest button in an open sheet's Controls box.
 * (A copy of the D&D site's js/rest.js, without its DM checklist, map tokens and combat feed.)
 *
 *   Short Rest: pick how many hit dice to spend, they're rolled (+ Con each, at least 1 HP a
 *   die) and the HP comes back. A Warlock's pact slots come back, and a Wizard can use Arcane
 *   Recovery (once per long rest).
 *   Long Rest: full HP, temp HP gone, all hit dice and spell slots back, death saves cleared.
 *
 * Racial abilities with limited uses (js/raceUses.js) come back too. What the sheet doesn't
 * track (Rage, Ki/Focus, Channel Divinity...) is listed as a reminder for each class; class and
 * subclass features with limited uses (js/classUses.js) are reset too.
 *
 * `who` is the open sheet: {owner, name, data}, where data() returns its saved data
 * (playerChar/<owner>/<name>).
 */
import { setDoc, showPopup } from './viMethods.js';
import { raceUsesToClear, raceInfo } from './raceUses.js';
import { featUsesToClear, featInfo } from './featUses.js';
import { classUsesReset, classInfo } from './classUses.js';

let open = false; //One rest popup at a time

const esc = (text) => String(text ?? "").replace(/[&<>"']/g, (c) => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"})[c]);
const num = (value, fallback = 0) => {let n = parseInt(value); return Number.isFinite(n) ? n : fallback;};
const popupDoc = () => {try{if(window.top.document.body){return window.top.document;}}catch(e){} return document;};

/* ------------------------------------------------------------------------------------ *
 *  Reading a character                                                                  *
 * ------------------------------------------------------------------------------------ */

const stats = (who) => who.data()?.["stats"] ?? {};
const nameOf = (who) => stats(who)["name"] || who.name;
const base = (who) => `playerChar/${who.owner}/${who.name}`;

/** Current / max / temp HP from the sheet. */
function hpOf(who)
{
    let s = stats(who);
    return {current: num(s["currentHp"]), max: num(s["maxHp"]), temp: num(s["tempHp"])};
}

/** Saves HP to the sheet. */
function saveHp(who, current, temp = null)
{
    if(hpOf(who).max <= 0){return;} //No max HP on this sheet
    setDoc(`${base(who)}/stats/currentHp`, `${current}`);
    if(temp != null){setDoc(`${base(who)}/stats/tempHp`, `${temp}`);}
}

/** Constitution modifier: the sheet's "+2" box, else worked out from the score. */
function conMod(who)
{
    let s = stats(who);
    let mod = parseInt(String(s["Constitution"] ?? "").replace("+", ""));
    if(Number.isFinite(mod)){return mod;}
    let score = parseInt(s["Constitution-ext"]);
    return Number.isFinite(score) ? Math.floor((score - 10) / 2) : 0;
}

/**
 * The hit-dice rows as the sheet shows them: [{dieSize: "d8", totalCount, currentCount}].
 * With none saved the sheet shows one row of d8s, one per level, all unused.
 */
function hitDiceOf(who)
{
    let s = stats(who);
    let level = num(s["lv"], 1);
    let rows = Object.values(s["multiclassHitDice"] ?? {});
    if(rows.length == 0){return [{dieSize: "d8", totalCount: level, currentCount: level}];}
    return rows.map((r) =>
    {
        let total = num(r.totalCount, 1);
        return {dieSize: /^d\d+$/.test(r.dieSize) ? r.dieSize : "d8", totalCount: total, currentCount: Math.max(0, Math.min(num(r.currentCount), total))};
    });
}

/** Used spell slots: {level: [checkbox keys]} (only slots the sheet still draws). */
function usedSlotsOf(who)
{
    let s = stats(who);
    let used = {};
    for(let level = 1; level <= 9; level++)
    {
        let count = num(s[`level${level}-slot`]);
        for(let i = 0; i < count; i++)
        {
            let key = `level${level}-cb-${i}`;
            if(s[key] == true){(used[level] ??= []).push(key);}
        }
    }
    return used;
}

const CLASSES = ["Artificer", "Barbarian", "Bard", "Cleric", "Druid", "Fighter", "Monk", "Paladin", "Ranger", "Rogue", "Sorcerer", "Warlock", "Wizard"];

/**
 * The classes named in the sheet's Class box ("Wizard (School of Necromancy)",
 * "Fighter 3 / Wizard 2"...), each with its level: the number after it, else the
 * character's level when there's only one class.
 */
function classesOf(who)
{
    let s = stats(who);
    let text = String(s["class"] ?? "");
    let found = [];
    for(let name of CLASSES)
    {
        let match = text.match(new RegExp(`\\b${name}\\b(?:[^\\d/,&+]*?(\\d+))?`, "i"));
        if(match){found.push({name, level: match[1] ? num(match[1]) : null, at: match.index});}
    }
    found.sort((a, b) => a.at - b.at);
    for(let c of found){c.level ??= found.length == 1 ? num(s["lv"], 1) : null;}
    return found;
}

/** What each class gets back that the sheet doesn't track (2024 rules). */
function remindersFor(classes, type)
{
    let list = [];
    let atLeast = (c, lv) => c.level == null || c.level >= lv;
    for(let c of classes)
    {
        let add = (text) => list.push(`<b>${c.name}:</b> ${text}`);
        if(type == "short")
        {
            switch(c.name)
            {
                case "Barbarian": add("regain one use of Rage."); break;
                case "Bard": if(atLeast(c, 5)){add("regain all uses of Bardic Inspiration (Font of Inspiration).");} break;
                case "Cleric": if(atLeast(c, 2)){add("regain one use of Channel Divinity.");} break;
                case "Druid": if(atLeast(c, 2)){add("regain one use of Wild Shape.");} break;
                case "Fighter": add("regain one use of Second Wind" + (atLeast(c, 2) ? ", and Action Surge." : ".")); break;
                case "Monk": if(atLeast(c, 2)){add("regain all Focus Points.");} break;
                case "Paladin": if(atLeast(c, 3)){add("regain one use of Channel Divinity.");} break;
                case "Sorcerer": if(atLeast(c, 5)){add("Sorcerous Restoration: regain sorcery points up to half your Sorcerer level (once per long rest).");} break;
                case "Warlock": add("all Pact Magic spell slots come back."); break;
                case "Wizard": add("Arcane Recovery (once per long rest)."); break;
            }
        }
        else
        {
            switch(c.name)
            {
                case "Artificer": add("Flash of Genius and other once-a-day features come back."); break;
                case "Barbarian": add("all uses of Rage."); break;
                case "Bard": add("all uses of Bardic Inspiration."); break;
                case "Cleric": add("all uses of Channel Divinity" + (atLeast(c, 10) ? ", and Divine Intervention." : ".")); break;
                case "Druid": add("all uses of Wild Shape."); break;
                case "Fighter": add("all uses of Second Wind and Action Surge" + (atLeast(c, 9) ? ", and Indomitable." : ".")); break;
                case "Monk": add("all Focus Points."); break;
                case "Paladin": add("Lay on Hands is refilled, and all uses of Channel Divinity."); break;
                case "Ranger": add("free castings of Hunter's Mark (Favored Enemy)."); break;
                case "Sorcerer": add("all Sorcery Points" + (atLeast(c, 5) ? ", and Sorcerous Restoration can be used again." : ".")); break;
                case "Warlock": add("Pact Magic slots" + (atLeast(c, 11) ? " and Mystic Arcanum spells." : ".")); break;
                case "Wizard": add("Arcane Recovery can be used again."); break;
            }
        }
    }
    return list;
}

/** A number box with the dashboard's + and - buttons either side. */
const stepper = (attrs) => `<span class="restStepper"><button type="button" class="inOrDe restStep" data-step="1">+</button><input type="number" ${attrs} min="0" step="1" value="0"><button type="button" class="inOrDe restStep" data-step="-1">-</button></span>`;

/** The "Also comes back" list: the racial abilities first, then feats, then the class reminders. */
const remindersHtml = (list, race = null, feat = null) =>
{
    let items = [race, feat].filter(Boolean).map((r) => `<b>${esc(r.title)}:</b> ${esc(r.list)}.`).concat(list);
    return items.length ? `<div class="restReminders"><p>Also comes back:</p><ul>${items.map((r) => `<li>${r}</li>`).join("")}</ul></div>` : "";
};

/** {title: "Fire Genasi", list: "Burning Hands and Flame Blade"} for the racial abilities a rest brings back, or "". */
function raceLine(who, type)
{
    let info = raceInfo(stats(who));
    let names = (info?.abilities ?? []).filter((a) => type == "long" || a.short).map((a) => a.name);
    if(!names.length){return "";}
    let list = names.length == 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
    return {title: info.title, list, many: names.length > 1};
}

/** {title: "Feats", list: "Lucky and Misty Step"} for the feat uses a rest brings back, or "". */
function featLine(who, type)
{
    let info = featInfo(stats(who));
    let names = [...new Set((info?.abilities ?? []).filter((a) => type == "long" || a.short).map((a) => a.label))];
    if(!names.length){return "";}
    let list = names.length == 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
    return {title: info.title, list, many: names.length > 1};
}

/** "Fighter (Battle Master): One use of Second Wind, Action Surge back." for what a rest put back (classUsesReset's list), or "". */
function classHtml(who, reset)
{
    let names = [...new Set(reset.map((r) => r[2]))];
    if(!names.length){return "";}
    let text = names.join(", ").replace(/^./, (c) => c.toUpperCase());
    return `<p class="restLine"><b>${esc(classInfo(stats(who))?.title ?? "Class")}:</b> ${esc(text)} back.</p>`;
}

const raceHtml = (r) => r ? `<p class="restLine"><b>${esc(r.title)}:</b> ${esc(r.list)} ${r.many ? "come" : "comes"} back.</p>` : "";

/* ------------------------------------------------------------------------------------ *
 *  The button                                                                           *
 * ------------------------------------------------------------------------------------ */

/** Hooks up the Rest button; sheet() returns the open sheet ({owner, name, data}) or null. */
export function setUpRest(button, sheet)
{
    if(!button){return;}
    button.onclick = async () =>
    {
        let who = sheet();
        if(open || !who){return;}
        if(!who.data()?.["stats"]){return showPopup({title: "Rest", message: "This sheet hasn't loaded yet."});}

        open = true;
        let choice = await showPopup({title: `Rest: ${nameOf(who)}`, message: "Which kind of rest?",
            buttons: [{label: "Short Rest", value: "short"}, {label: "Long Rest", value: "long", primary: true}, {label: "Cancel", value: null}]});
        open = false;
        if(choice == "short"){shortRest(who);}
        else if(choice == "long"){confirmLongRest(who);}
    };
}

/* ------------------------------------------------------------------------------------ *
 *  Short rest                                                                           *
 * ------------------------------------------------------------------------------------ */

async function shortRest(who)
{
    if(open){return;}
    open = true;
    try{await shortRestPopup(who);}
    finally{open = false;}
}

async function shortRestPopup(who)
{
    let hp = hpOf(who);
    let dice = hitDiceOf(who);
    let con = conMod(who);
    let classes = classesOf(who);
    let names = classes.map((c) => c.name);
    let onlyWarlock = names.length == 1 && names[0] == "Warlock";
    let used = usedSlotsOf(who);
    let wizard = classes.find((c) => c.name == "Wizard");
    let s = stats(who);

    //Arcane Recovery: slots with levels adding up to half the Wizard level (rounded up), none 6th+
    let recoveryBudget = wizard ? Math.ceil((wizard.level ?? num(s["lv"], 1)) / 2) : 0;
    let recoverable = Object.keys(used).map(Number).filter((l) => l <= 5);
    let canRecover = wizard && s["arcaneRecoveryUsed"] != true && s["class-wizard-arcaneRecovery-0"] != true && recoverable.length > 0; //(also the class-feature icon, js/classUses.js)

    let conText = `${con >= 0 ? "+" : ""}${con}`;
    let html = `<p class="restLine">HP: <b>${hp.current} / ${hp.max}</b></p>`;

    let anyDice = dice.some((d) => d.currentCount > 0);
    html += `<h4 class="restHeading">Spend hit dice <span class="restNote">(each die ${conText} Con, at least 1 HP)</span></h4>`;
    if(anyDice)
    {
        html += `<div class="restRows">` + dice.map((d, i) => d.currentCount > 0
            ? `<label class="restRow">${d.dieSize} <span class="restNote">(${d.currentCount} left)</span> ${stepper(`class="numberInput restDice" data-row="${i}" max="${d.currentCount}"`)}</label>`
            : "").join("") + `</div>`;
    }
    else{html += `<p class="restNote">No hit dice left. They come back on a long rest.</p>`;}

    if(onlyWarlock && Object.keys(used).length){html += `<p class="restLine">Your used Pact Magic slots will come back.</p>`;}

    if(canRecover)
    {
        html += `<h4 class="restHeading">Arcane Recovery <span class="restNote">(once per long rest: up to ${recoveryBudget} spell level${recoveryBudget == 1 ? "" : "s"} of slots, none 6th or higher)</span></h4><div class="restRows">`
            + recoverable.map((l) => `<label class="restRow">Level ${l} <span class="restNote">(${used[l].length} used)</span> ${stepper(`class="numberInput restRecover" data-level="${l}" max="${used[l].length}"`)}</label>`).join("")
            + `</div>`;
    }

    html += remindersHtml(remindersFor(classes.filter((c) => !(c.name == "Warlock" && onlyWarlock) && !(c.name == "Wizard" && canRecover)), "short"), raceLine(who, "short"), featLine(who, "short"));

    let doc = popupDoc();
    let waiting = showPopup({title: `Short Rest: ${nameOf(who)}`, html, boxClass: "restPopup",
        buttons: [{label: "Take Short Rest", value: true, primary: true}, {label: "Cancel", value: null}]});

    //Read the boxes as they change (the popup is gone by the time it answers)
    let box = [...doc.querySelectorAll(".restPopup")].pop();
    let clamp = (input) => {let v = Math.max(0, Math.min(num(input.value), num(input.max))); if(String(v) != input.value){input.value = v;} return v;};
    let spend = dice.map(() => 0);
    let recover = {};
    for(let input of box.querySelectorAll(".restDice")){input.oninput = () => {spend[num(input.dataset.row)] = clamp(input);};}
    let primary = box.querySelector(".popupPrimary");
    for(let step of box.querySelectorAll(".restStep"))
    {
        step.onclick = () =>
        {
            let input = step.parentElement.querySelector("input");
            input.value = Math.max(0, Math.min(num(input.value) + num(step.dataset.step), num(input.max)));
            input.dispatchEvent(new Event("input"));
        };
    }
    for(let input of box.querySelectorAll(".restRecover"))
    {
        input.oninput = () =>
        {
            //Each level can only go up to what's left of the budget
            let level = num(input.dataset.level);
            let others = Object.entries(recover).reduce((sum, [l, n]) => sum + (num(l) == level ? 0 : l * n), 0);
            let fits = Math.floor((recoveryBudget - others) / level);
            let v = Math.max(0, Math.min(num(input.value), num(input.max), fits));
            if(String(v) != input.value){input.value = v;}
            recover[level] = v;
        };
    }

    let answer = await waiting;
    if(!answer){return;}

    //Roll the hit dice
    let rolls = [];
    let healed = 0;
    let parts = [];
    dice.forEach((d, i) =>
    {
        let count = Math.min(spend[i], d.currentCount);
        if(count <= 0){return;}
        let size = num(d.dieSize.slice(1), 8);
        let these = [];
        for(let n = 0; n < count; n++)
        {
            let roll = 1 + Math.floor(Math.random() * size);
            let gain = Math.max(1, roll + con);
            these.push(roll);
            healed += gain;
        }
        d.currentCount -= count;
        rolls.push({die: d.dieSize, these});
        parts.push(`${count}${d.dieSize} (${these.join(", ")})`);
    });

    let spentDice = rolls.length > 0;
    let newHp = Math.min(hp.max, hp.current + healed);
    let gained = newHp - hp.current;
    if(spentDice)
    {
        saveHp(who, newHp);
        setDoc(`${base(who)}/stats/multiclassHitDice`, dice);
        if(hp.current == 0 && newHp > 0){clearDeathSaves(who);}
    }

    //Spell slots
    let slotNote = "";
    let raceBack = raceLine(who, "short");
    let featBack = featLine(who, "short");
    for(let key of raceUsesToClear(s, "short")){setDoc(`${base(who)}/stats/${key}`, false);}
    for(let key of featUsesToClear(s, "short")){setDoc(`${base(who)}/stats/${key}`, false);}
    let classReset = classUsesReset(s, "short");
    let classBack = classHtml(who, classReset); //(before the rest changes anything)
    for(let [key, value] of classReset){setDoc(`${base(who)}/stats/${key}`, value);}
    if(onlyWarlock && Object.keys(used).length)
    {
        for(let keys of Object.values(used)){for(let key of keys){setDoc(`${base(who)}/stats/${key}`, false);}}
        slotNote = "Pact Magic slots restored.";
    }
    let recovered = Object.entries(recover).filter(([, n]) => n > 0);
    if(canRecover && recovered.length)
    {
        for(let [level, n] of recovered){for(let key of used[level].slice(0, n)){setDoc(`${base(who)}/stats/${key}`, false);}}
        setDoc(`${base(who)}/stats/arcaneRecoveryUsed`, true);
        setDoc(`${base(who)}/stats/class-wizard-arcaneRecovery-0`, true); //Its icon on the dashboard
        slotNote = `Arcane Recovery: ${recovered.map(([l, n]) => `${n} level ${l}`).join(", ")} slot${recovered.reduce((s, [, n]) => s + n, 0) == 1 ? "" : "s"} back.`;
    }


    let result = spentDice
        ? `<p class="restLine">Rolled ${parts.join(" + ")}, ${conText} Con each.</p><p class="restBig">+${gained} HP</p><p class="restLine">HP: <b>${newHp} / ${hp.max}</b>${healed > gained ? ` <span class="restNote">(${healed} rolled, capped at your max)</span>` : ""}</p>`
        : `<p class="restLine">No hit dice spent.</p>`;
    if(slotNote){result += `<p class="restLine">${esc(slotNote)}</p>`;}
    result += raceHtml(raceBack) + classBack + raceHtml(featBack);
    await showPopup({title: "Short Rest done", html: result, boxClass: "restPopup"});
}

/* ------------------------------------------------------------------------------------ *
 *  Long rest                                                                            *
 * ------------------------------------------------------------------------------------ */

async function confirmLongRest(who)
{
    if(open){return;}
    open = true;
    try
    {
        let html = `<p class="restLine">Your HP goes back to full and temp HP goes away. All hit dice and spell slots come back, and death saves are cleared.</p>`
            + remindersHtml(remindersFor(classesOf(who), "long"), raceLine(who, "long"), featLine(who, "long"));
        let go = await showPopup({title: `Long Rest: ${nameOf(who)}`, html, boxClass: "restPopup",
            buttons: [{label: "Take Long Rest", value: true, primary: true}, {label: "Cancel", value: null}]});
        if(!go){return;}
        let race = raceLine(who, "long"); //(before the rest clears anything)
        let feat = featLine(who, "long");
        let classBack = classHtml(who, classUsesReset(stats(who), "long"));
        let hp = longRest(who);
        await showPopup({title: "Long Rest done", html: `<p class="restBig">${hp.max} / ${hp.max} HP</p><p class="restLine">Hit dice and spell slots restored.</p>` + raceHtml(race) + classBack + raceHtml(feat), boxClass: "restPopup"});
    }
    finally{open = false;}
}

/** Does a long rest for one character; returns their HP. */
function longRest(who)
{
    let hp = hpOf(who);
    saveHp(who, hp.max, 0);
    let dice = hitDiceOf(who).map((d) => ({...d, currentCount: d.totalCount}));
    setDoc(`${base(who)}/stats/multiclassHitDice`, dice);
    for(let keys of Object.values(usedSlotsOf(who))){for(let key of keys){setDoc(`${base(who)}/stats/${key}`, false);}}
    if(stats(who)["arcaneRecoveryUsed"]){setDoc(`${base(who)}/stats/arcaneRecoveryUsed`, false);}
    for(let key of raceUsesToClear(stats(who), "long")){setDoc(`${base(who)}/stats/${key}`, false);}
    for(let key of featUsesToClear(stats(who), "long")){setDoc(`${base(who)}/stats/${key}`, false);}
    for(let [key, value] of classUsesReset(stats(who), "long")){setDoc(`${base(who)}/stats/${key}`, value);}
    clearDeathSaves(who);
    return hp;
}

function clearDeathSaves(who)
{
    let s = stats(who);
    for(let key of ["success1", "success2", "success3", "fail1", "fail2", "fail3"])
    {
        if(s[key] == true){setDoc(`${base(who)}/stats/${key}`, false);}
    }
}
