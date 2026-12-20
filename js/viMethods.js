/**
 * viMethods.js — the shared toolbox for the Sheets site. Every other script imports from here.
 *
 *   • Connects to Sheets' own Firebase project (separate from the Infused / one-shot
 *     campaign sites) and exports `auth`, `database` and `storage`.
 *   • setDoc / deleteDoc: the one way the site writes to the database.
 *   • passwordReset: emails a password-reset link (Sheets uses real email accounts).
 *   • Small helpers: toTitleCase, statFormat (+3 / -1), reload, createCard, etc.
 *
 * Data layout: playerChar/<Account>/<Character>/ holds each sheet
 * (stats, image, presets...), and playerChar/<Account>/ also keeps
 * currentSheet, zoomSheetLevel and sharedSheets.
 *
 * Note: the Firebase config below is meant to be public (all web apps ship it);
 * what protects the data is the database's security rules, not this key.
 */

"use strict";
import { initializeApp } from 'https://www.gstatic.com/firebasejs/9.15.0/firebase-app.js';
import { getDatabase, ref, set } from 'https://www.gstatic.com/firebasejs/9.15.0/firebase-database.js';
import { getAuth, sendPasswordResetEmail } from 'https://www.gstatic.com/firebasejs/9.15.0/firebase-auth.js';
import { getStorage, uploadBytes, getDownloadURL, ref as sRef } from "https://www.gstatic.com/firebasejs/9.15.0/firebase-storage.js";

// Firebase project settings. Every page that imports this file shares this one connection.
const firebaseApp = initializeApp
({
    apiKey: "AIzaSyCbXEHrEWp-WEKriotvpeD7AQq2k-rCluE",
    authDomain: "sheets-fd946.firebaseapp.com",
    databaseURL: "https://sheets-fd946-default-rtdb.firebaseio.com",
    projectId: "sheets-fd946",
    storageBucket: "sheets-fd946.firebasestorage.app",
    messagingSenderId: "1088842294165",
    appId: "1:1088842294165:web:02ce4992c44d04ab378c9c",
    measurementId: "G-FSL9K4SQ84",
    storageBucket: "gs://sheets-fd946.firebasestorage.app"
}); //Connects to database

export let auth = getAuth(); //Logs into accounts
export let database = getDatabase(); //Sets up connection
export let storage = getStorage(firebaseApp);
export let quickAction = false;
// Which ability score each skill uses (e.g. stealth -> Dexterity). Used when working out skill bonuses.
export let skillDecrypt = {"athletics" : "Strength", "acrobatics" : "Dexterity", "slightOfHand" : "Dexterity", "stealth" : "Dexterity", "arcana" : "Intelligence", "history" : "Intelligence", "investigation" : "Intelligence", "nature" : "Intelligence", "religion" : "Intelligence", "animalHandling" : "Wisdom", "insight" : "Wisdom", "medicine" : "Wisdom", "perception" : "Wisdom", "survival" : "Wisdom",  "deception" : "Charisma",  "intimidation" : "Charisma",  "performance" : "Charisma",  "persuasion" : "Charisma"};

/**
 * Uploads a picture the player picked: compresses it (max ~0.4 MB, 1024px) in the
 * browser, stores it in Firebase Storage at `structure`, and saves the public link.
 * For type "portrait" it's saved as playerChar/<player>/<charName>/image and shown at once.
 */
export async function handleImageUpload(event, structure, type, player, charName)
{
    if(event.target.files)
    {
        let imageFile = event.target.files[0];
        
        const options = {
            maxSizeMB: 0.4,          // Max size 200KB (Perfect for tokens/sheets)
            maxWidthOrHeight: 1024, // Keeps it crisp but not massive
            useWebWorker: true
        };

        try {
            console.log("Compressing...");
            const compressedFile = await imageCompression(imageFile, options);
            
            // --- STEP 2: UPLOAD TO STORAGE ---
            // Saving it as the player's name ensures they only ever have ONE file (saves space)
            const storageRef = sRef(storage, structure);
            
            const snapshot = await uploadBytes(storageRef, compressedFile);
            
            // --- STEP 3: GET THE PERMANENT URL ---
            const downloadURL = await getDownloadURL(snapshot.ref);
            
            // --- STEP 4: UPDATE FIREBASE REALTIME DB ---
            // This ensures the "Source of Truth" is updated for everyone
            switch(type)
            {
                case "portrait":
                    setDoc(`playerChar/${player}/${charName}/image`, downloadURL);
                    document.getElementById("portrait").src = downloadURL;
                    document.getElementById("portrait").style.display = "block";
                    break;
            }
        } 
        
        catch (error) 
        {
            popupAlert(`The upload didn't work: ${error?.message ?? error}`, "Upload failed");
        }
    }
}

/**
 * Asks Firebase to email a password-reset link to `email`, then reports whether it worked.
 */
export async function passwordReset(email)
{
    try 
    {
        await sendPasswordResetEmail(auth, email);
        popupAlert("Email sent. Check your inbox (and spam folder) for the reset link.", "Reset email sent");
    } 
    
    catch (error) 
    {
        popupAlert(error.message, "Couldn't send the email");
    }
}

/**
 * Turns "quick action" mode on or off. In that mode createCard() makes compact buttons
 * instead of full parchment cards (used by the Quick Action overlay).
 */
export function setQuickAction(bool)
{
    quickAction = bool;
}

/**
 * Works out where each grid square is, in pixels, on the battle map.
 * The map image is 26×26 squares (A–Z down, 1–26 across). `pos[i]` is the pixel offset
 * of column/row i. The "bumper" and "movement" numbers were tuned by hand for each
 * Bootstrap screen-size breakpoint so tokens land exactly on the squares.
 * Returns everything in one object, used by map.js and mapControler.js.
 */
export function setMapValue()
{
    const body = document.querySelector("body"); //gridMap
    const rect = body.getBoundingClientRect();
    let trueMapSize = 2030;
    let mapSize = (trueMapSize * (8 / 10));
    let bumper = Math.round(trueMapSize / 26) * 0.011;
    let distance = Math.round(mapSize / 26);
    let movement = distance * 1.18999999999999999;
    let bubble = 35;

    if(screen.width < 576)
    {
        bumper = Math.round(trueMapSize / 26) * 0.149;
        movement = distance * 1.290059;
    }

    else if(screen.width < 768)
    {
        bumper = Math.round(trueMapSize / 26) * 0.139999;
        movement = distance * 1.290319999;
    }
 
    else if(screen.width < 992)
    {
        bumper = Math.round(trueMapSize / 26) * 0.1299999;
        movement = distance * 1.2899999;
    }

    else if(screen.width < 1200)
    {
        bumper = Math.round(trueMapSize / 26) * 0.04244;
        movement = distance * 1.1799;
    }

    else if(screen.width < 1400)
    {
        bumper = Math.round(trueMapSize / 26) * 0.04235;
        movement = distance * 1.1933183;
    }

    let disAndBum = distance + bumper;
    disAndBum = parseInt(disAndBum);
    movement = parseInt(movement);
    let pos = [disAndBum, disAndBum + movement, disAndBum + (movement * 2), disAndBum + (movement * 3), disAndBum + (movement * 4), disAndBum + (movement * 5), disAndBum + (movement * 6), disAndBum + (movement * 7), disAndBum + (movement * 8), disAndBum + (movement * 9), disAndBum + (movement * 10), disAndBum + (movement * 11), disAndBum + (movement * 12), disAndBum + (movement * 13), disAndBum + (movement * 14), disAndBum + (movement * 15), disAndBum + (movement * 16), disAndBum + (movement * 17), disAndBum + (movement * 18), disAndBum + (movement * 19), disAndBum + (movement * 20), disAndBum + (movement * 21), disAndBum + (movement * 22), disAndBum + (movement * 23), disAndBum + (movement * 24), disAndBum + (movement * 25)];
    let yPos = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L", "M", "N", "O", "P", "Q", "R", "S", "T", "U", "V", "W", "X", "Y", "Z"];
    let xPos = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14", "15", "16", "17", "18", "19", "20", "21", "22", "23", "24", "25", "26"];
    
    let map = {"trueMapSize" : trueMapSize, "mapSize" : mapSize, "bumper" : bumper, "distance" : distance, "movement" : movement, "disAndBum" : disAndBum, "pos" : pos, "xPos" : xPos, "yPos" : yPos, "bubble" : bubble};
    return map;
}

/**
 * Capitalises the first letter of every word: "help me" -> "Help Me".
 * Used wherever names are shown, since many are typed or stored in lower case.
 */
export function toTitleCase(word)
{
    let finalWord = "";
    if(word.includes(" ")) //More than one word
    {
        word = word.split(" "); 
        for(let singleWord of word)
        {
            finalWord += `${singleWord[0].toUpperCase() + singleWord.slice(1)} `; //Capitilize each word in the varible
        }
        finalWord = finalWord.slice(0, finalWord.length - 1);
    }

    else //If only one word given
    {
        finalWord = word[0].toUpperCase() + word.slice(1); //Caps the one word
    }

    return finalWord;
}

/**
 * Builds a card and adds it to the element with id `location`.
 *   title: card heading
 *   text:  array of lines; each becomes its own paragraph
 * Normally a parchment card ("card notes"); in quick-action mode a small button instead.
 */
export function createCard(title, text, location)
{
    if(!quickAction)
    {   
        let cardDiv = document.createElement("div");
        cardDiv.setAttribute("class", "card notes");
        let cardBody = document.createElement("div");
        cardBody.setAttribute("class", "card-body notes");
        let cardTitle = document.createElement("h5");
        cardTitle.setAttribute("class", "card-title");
        cardTitle.innerHTML = title;
        cardBody.appendChild(cardTitle);

        for(let i = 0; i < text.length; i++) //For each sentence in the card
        {
            let cardText = document.createElement("p");
            cardText.setAttribute("class", "card-text");
            cardText.style.margin = "3px";
            cardText.innerHTML = text[i];
            cardBody.appendChild(cardText);
        }
        
        let noteDisplay = document.getElementById(location);
        noteDisplay.appendChild(cardDiv);
        cardDiv.appendChild(cardBody);
    }
    
    else
    {
        let card = document.createElement("button");
        card.classList = "center gridButton card-body text-brass bg-oak";
        card.innerHTML = title;

        let noteDisplay = document.getElementById(location);
        noteDisplay.appendChild(card); 
    }
}

/* ------------------------------------------------------------------------------------ *
 *  Long-press = right-click on phones                                                  *
 *  Phones have no right button (and iPhones never send a right-click), so holding a    *
 *  finger still for half a second sends one to whatever is under it, but only on    *
 *  things that have a right-click (an oncontextmenu handler: stats, initiative,       *
 *  spells, actions, abilities). Anywhere else (text boxes) the phone's own             *
 *  hold-to-select works.                                                               *
 *  Moving the finger (scrolling) cancels it, and the tap that ends a long-press isn't  *
 *  also counted as a click. Android's own long-press right-click isn't doubled.        *
 * ------------------------------------------------------------------------------------ */
(function longPressRightClick()
{
    if(typeof window == "undefined" || !("ontouchstart" in window) || window.longPressReady){return;}
    window.longPressReady = true;

    const HOLD_MS = 450;
    const SLOP = 10; //How far (px) the finger may wander and still count as holding still
    let timer = null, start = null, fired = false, touching = false;
    let cancel = () => {clearTimeout(timer); timer = null;};
    //Only things with a right-click action: an oncontextmenu handler, or marked data-right-click (the map ruler)
    let hasRightClick = (el) => {for(let n = el; n && n.nodeType == 1; n = n.parentElement){if(typeof n.oncontextmenu == "function" || n.dataset?.rightClick){return true;}} return false;};
    //After a long-press acts (often opening another screen under the finger), the phone would
    //go on to select text with the same held finger: no selecting until the finger lifts
    let docs = () => {let list = [document]; try{if(window.top.document != document){list.push(window.top.document);}}catch(e){} return list;};
    let noSelect = (e) => e.preventDefault();
    let blockSelect = (on) =>
    {
        for(let doc of docs())
        {
            doc.documentElement.classList.toggle("longPressing", on);
            if(on){doc.addEventListener("selectstart", noSelect, true);}
            else{doc.removeEventListener("selectstart", noSelect, true);}
            try{doc.getSelection()?.removeAllRanges();}catch(e){}
        }
    };
    let fire = () =>
    {
        cancel();
        fired = true;
        blockSelect(true);
        setTimeout(() => blockSelect(false), 4000); //In case the lift never arrives (the screen changed under the finger)
        let target = document.elementFromPoint(start.x, start.y) ?? start.target;
        target.dispatchEvent(new MouseEvent("contextmenu", {bubbles: true, cancelable: true, view: window, clientX: start.x, clientY: start.y, screenX: start.x, screenY: start.y, button: 2, buttons: 2}));
        try{navigator.vibrate?.(15);}catch(err){}
    };

    document.addEventListener("touchstart", (e) =>
    {
        if(document.documentElement.classList.contains("longPressing")){blockSelect(false);}
        cancel();
        fired = false;
        touching = e.touches.length == 1;
        if(!touching || !hasRightClick(e.target)){return;} //Nothing to right-click: leave the hold to the phone (selecting text)

        let t = e.touches[0];
        start = {x: t.clientX, y: t.clientY, target: e.target, at: Date.now()};
        timer = setTimeout(fire, HOLD_MS);
    }, {passive: true});

    document.addEventListener("touchmove", (e) =>
    {
        let t = e.touches[0];
        if(start && t && Math.hypot(t.clientX - start.x, t.clientY - start.y) > SLOP){cancel();}
    }, {passive: true});

    document.addEventListener("touchend", (e) =>
    {
        cancel();
        touching = false;
        if(fired){e.preventDefault(); setTimeout(() => blockSelect(false), 400);} //The long-press already acted: no click as well
    }, {passive: false});

    //iPhones take over a held finger (text loupe, image preview) and cancel the touch just
    //before the timer: a still finger held that long still counts as a long-press
    document.addEventListener("touchcancel", () =>
    {
        let held = timer && start && Date.now() - start.at >= 300;
        cancel();
        touching = false;
        if(held){fire();}
        if(fired){setTimeout(() => blockSelect(false), 400);}
    }, {passive: true});

    //Android sends its own right-click on a long-press: use whichever comes first, not both
    document.addEventListener("contextmenu", (e) =>
    {
        if(!e.isTrusted || !touching){return;}
        if(fired){e.preventDefault(); e.stopImmediatePropagation(); return;}
        cancel();
        fired = true;
    }, true);
})();

/**
 * Writes `toChange` to the database at `path`, replacing whatever was there.
 * Every save on the site goes through here (e.g. setDoc("currentMap/Ben/currentHp", "12")).
 */
export function setDoc(path, toChange)
{
    return set(ref(database, path), toChange); //(a promise: await it to know the save is done)
}

/**
 * Deletes whatever is stored at `path` in the database (by setting it to null).
 */
export function deleteDoc(path)
{
    return set(ref(database, path), null);
}

/**
 * Picks the little health-bar picture shown under a token.
 * Temp HP shows its own bar; otherwise the bar steps down at 100%, 80%, 60%, 40%, above 0 and 0.
 * Max and current both "0" means "don't show a bar" (used for objects).
 */
export function returnHpImage(maxHp, tempHp, currentHp)
{
    let fraction = parseInt(currentHp) / parseInt(maxHp);

    if(tempHp != null)
    {
        if(tempHp != "0")
        {
            return "images/map/hpBar/tempHp.png";
        }
    }

    if(maxHp == "0" && currentHp == "0")
    {
        return "images/map/hpBar/invisible.png";
    }

    else if(fraction == 1)
    {
        return "images/map/hpBar/hpBar1.png";
    }

    else if(fraction >= .8)
    {
        return "images/map/hpBar/hpBar2.png";
    }

    else if(fraction >= .6)
    {
        return "images/map/hpBar/hpBar3.png";
    }

    else if(fraction >= .4)
    {
        return "images/map/hpBar/hpBar4.png";
    }

    else if(fraction > 0)
    {
        return "images/map/hpBar/hpBar5.png";
    }

    else if(fraction == 0)
    {
        return "images/map/hpBar/hpBar6.png";
    }  
}

/**
 * Basic safety check on text typed by players before it's used to build page content.
 * Removes spaces, swaps double quotes/backticks for single quotes, and rejects (returns null,
 * with an alert) anything containing < > ; @ ( ).
 */
export function clenseInput(toClense)
{
    let badChars = ["<", ">", ";", "(", ")"];
    let isOk = true;

    toClense = toClense.replaceAll(" ", "");
    toClense = toClense.replaceAll("\"", "\'");
    toClense = toClense.replaceAll("\`", "\'");

    for(let bad of badChars)
    {
        if(toClense.includes(bad)) //If the input contains a bad char
        {
            popupAlert(`"${bad}" can't be used here. Please remove it and try again.`);
            isOk = false;
        }
    }

    if(isOk)
    {
        return toClense;
    }

    else
    {
        return null;
    }
}

/**
 * Shows a modifier the D&D way: 3 -> "+3", 0 -> "+0", -1 -> "-1".
 */
export function statFormat(stat)
{
    stat = parseInt(stat);

    if(stat >= 0)
    {
        return "+" + stat;
    }

    else
    {
        return `${stat}`;
    }
}

/**
 * Reloads the page after `seconds` seconds (lets a database write finish first).
 */
export function reload(seconds)
{
    setTimeout(function(){location.reload();}, 1000 * seconds);
}

/**
 * Inserts `elemToPlace` into the page directly before `referenceElement`.
 */
export function placeBefore(elemToPlace, referenceElement)
{ 
    referenceElement.parentElement.insertBefore(elemToPlace, referenceElement);
}

/**
 * Makes a small inline "Name:" label (an <h6>) for building forms in code.
 */
export function createLabel(name)
{
    let label = document.createElement("h6");
    label.innerHTML = `${name}:`;
    label.style.display = "inline";
    label.classList = "text-brass";
    return label;
}
/* ------------------------------------------------------------------------------------ *
 *  Popups                                                                               *
 *  The site's own popup box (instead of the browser's alert / confirm / prompt): a      *
 *  framed box in the middle of a dimmed page, buttons at the bottom in the middle.      *
 *  Clicking the dimmed area or pressing Esc closes it (as "no" / cancel). It's always   *
 *  drawn on the top page, so a popup from the zoomed sheet frame isn't shrunk.          *
 * ------------------------------------------------------------------------------------ */

/**
 * Phones: keeps a popup on the part of the page that's actually on screen. When the page is
 * zoomed, or the browser bars change size, "the screen" for CSS isn't what you see, so the
 * popup could run off the edge with its buttons out of reach. Returns a function that stops it.
 */
function fitToScreen(doc, backdrop, box)
{
    let win = doc.defaultView;
    let vv = win?.visualViewport;
    if(!vv){return () => {};}
    let fit = () =>
    {
        let zoom = vv.scale || 1; //Pinch-zoomed in: shown at its normal size anyway
        let width = vv.width * zoom, height = vv.height * zoom, pad = Math.min(20, width * .04);
        Object.assign(backdrop.style, {inset: "auto", left: `${vv.offsetLeft}px`, top: `${vv.offsetTop}px`, width: `${width}px`, height: `${height}px`, padding: `${pad}px`, transform: zoom == 1 ? "" : `scale(${1 / zoom})`, transformOrigin: "0 0"});
        box.style.maxHeight = `${Math.max(200, height - 2 * pad)}px`;
    };
    fit();
    vv.addEventListener("resize", fit);
    vv.addEventListener("scroll", fit);
    return () => {vv.removeEventListener("resize", fit); vv.removeEventListener("scroll", fit);};
}

/**
 * Shows a popup and resolves with the pressed button's value (or `dismissValue` when
 * closed by clicking outside / Esc).
 *   message: text (line breaks kept)      buttons: [{label, value, primary}]
 *   input:   {value, placeholder}  adds a text box; its text is the result of a primary button
 *   copy:    true adds a Copy button that copies the input's text
 *   html:    trusted markup from the site's own data (e.g. a spell card)
 *   boxClass: extra class for the box (popupSpell, popupTall)
 *   stayOpen: true means clicking outside or Esc doesn't close it (the spell editor)
 *   onOpen:  onOpen(box, close) is called once it's shown, to wire up a form inside it
 */
export function showPopup({title = "", message = "", html = "", boxClass = "", buttons = [{label: "Done", value: true, primary: true}], input = null, copy = false, dismissValue = null, stayOpen = false, onOpen = null} = {})
{
    let doc = document;
    try{if(window.top.document.body){doc = window.top.document;}}catch(e){} //Same site: draw on the top page

    return new Promise((resolve) =>
    {
        let el = (tag, cls, text) => {let e = doc.createElement(tag); if(cls){e.className = cls;} if(text != undefined){e.textContent = text;} return e;};

        let backdrop = el("div", "popupBackdrop");
        let box = el("div", ("popupBox " + boxClass).trim());
        box.setAttribute("role", "dialog");
        if(title){box.appendChild(el("h3", "popupTitle", title));}
        if(message){box.appendChild(el("p", "popupMessage", message));}
        if(html){let body = el("div", "popupBody"); body.innerHTML = html; box.appendChild(body);}

        let field = null;
        if(input)
        {
            let row = el("div", "popupInputRow");
            field = el("input", "popupInput");
            field.type = "text";
            field.value = input.value ?? "";
            field.placeholder = input.placeholder ?? "";
            row.appendChild(field);

            if(copy)
            {
                let copyBtn = el("button", "gridButton popupCopy", "Copy");
                copyBtn.onclick = async () =>
                {
                    field.select();
                    try{await navigator.clipboard.writeText(field.value);}catch(e){doc.execCommand?.("copy");}
                    copyBtn.textContent = "Copied!";
                };
                row.appendChild(copyBtn);
            }

            box.appendChild(row);
        }

        let stopFit = () => {};
        let close = (value) =>
        {
            doc.removeEventListener("keydown", keys, true);
            stopFit();
            backdrop.remove();
            resolve(value);
        };

        let keys = (e) =>
        {
            if(e.key == "Escape" && !stayOpen){e.preventDefault(); close(dismissValue);}
            else if(e.key == "Enter" && (doc.activeElement == field || (!field && !doc.activeElement?.closest?.("input, textarea, select, button, [contenteditable]"))))
            {
                let primary = buttons.find((b) => b.primary) ?? buttons[buttons.length - 1];
                e.preventDefault();
                close(field && primary.value !== false && primary.value !== null ? field.value : primary.value);
            }
        };

        let row = el("div", "popupButtons");
        for(let b of buttons)
        {
            let button = el("button", "gridButton" + (b.primary ? " popupPrimary" : ""), b.label);
            button.onclick = () => close(field && b.primary ? field.value : b.value);
            row.appendChild(button);
        }
        box.appendChild(row);

        backdrop.onclick = (e) => {if(e.target == backdrop && !stayOpen){close(dismissValue);}}; //stayOpen: only its own buttons close it
        backdrop.appendChild(box);
        doc.body.appendChild(backdrop);
        stopFit = fitToScreen(doc, backdrop, box);
        onOpen?.(box, close); //Lets a form wire up its own fields and buttons (close(value) resolves the popup)
        doc.addEventListener("keydown", keys, true);
        (field ?? row.querySelector(".popupPrimary") ?? row.lastChild)?.focus({preventScroll: true});
        if(field && copy){field.select();}
    });
}

/** A message with Done. */
export function popupAlert(message, title = "")
{
    return showPopup({title, message, dismissValue: true});
}

/** A yes / no question: resolves true or false (closing it counts as no). */
export function popupConfirm(message, {title = "", yes = "Yes", no = "No"} = {})
{
    return showPopup({title, message, dismissValue: false, buttons: [{label: no, value: false}, {label: yes, value: true, primary: true}]});
}

/** Asks for some text: resolves with it, or null when cancelled. */
export function popupPrompt(message, {title = "", value = "", placeholder = "", ok = "OK"} = {})
{
    return showPopup({title, message, input: {value, placeholder}, buttons: [{label: "Cancel", value: null}, {label: ok, value: true, primary: true}]});
}
