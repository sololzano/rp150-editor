// RP150 Editor — Copyright (C) 2026 sololzano
// SPDX-License-Identifier: GPL-3.0-only

use rp150_editor::{catalog, Bank, Pedal, Preset, Slot};
use serde::Serialize;
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender, SyncSender};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Mutex,
};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};
use tauri::{ipc::Channel, Manager, State};

#[derive(Clone, Serialize)]
struct Snapshot {
    revision: u64,
    status: &'static str,
    detail: String,
    banks: Vec<Bank>,
    preset: Option<Preset>,
}

impl Snapshot {
    fn publish(&mut self, subscriber: &Option<Channel<EditorUpdate>>) {
        self.revision += 1;
        if let Some(channel) = subscriber {
            let _ = channel.send(EditorUpdate::Snapshot(self.clone()));
        }
    }
}

#[derive(Clone, Serialize)]
#[serde(tag = "kind", content = "snapshot", rename_all = "snake_case")]
enum EditorUpdate {
    Snapshot(Snapshot),
    CloseRequested,
}

enum Action {
    Load { slot: Slot, discard: bool },
    Edit { id: u16, position: u8, value: u32 },
    Store { index: u8, name: Option<String> },
    Refresh,
}

type ActionResult = Result<(), String>;

enum Request {
    Subscribe(Channel<EditorUpdate>),
    CloseRequested,
    Inspect(SyncSender<Result<Snapshot, String>>),
    Act {
        revision: u64,
        action: Action,
        reply: SyncSender<Result<Snapshot, String>>,
    },
    Stop,
}

struct DeviceWorker {
    sender: Sender<Request>,
    thread: Mutex<Option<JoinHandle<()>>>,
    subscribed: AtomicBool,
}

impl DeviceWorker {
    fn start() -> Self {
        let (sender, receiver) = mpsc::channel();
        Self {
            sender,
            thread: Mutex::new(Some(thread::spawn(move || run_device(receiver)))),
            subscribed: AtomicBool::new(false),
        }
    }

    fn stop(&self) {
        let _ = self.sender.send(Request::Stop);
        if let Some(thread) = self.thread.lock().unwrap().take() {
            let _ = thread.join();
        }
    }
}

fn apply_action(
    pedal: &mut Pedal,
    snapshot: &mut Snapshot,
    subscriber: &Option<Channel<EditorUpdate>>,
    revision: u64,
    action: Action,
) -> ActionResult {
    if let Action::Refresh = action {
        let banks = vec![
            pedal.bank(1).map_err(|error| error.to_string())?,
            pedal.bank(0).map_err(|error| error.to_string())?,
        ];
        snapshot.banks = banks;
        snapshot.preset = Some(pedal.preset().map_err(|error| error.to_string())?);
        snapshot.publish(subscriber);
        return Ok(());
    }
    if revision != snapshot.revision {
        return Err("The pedal changed. Review the current preset and try again.".into());
    }
    let before = pedal.preset().map_err(|error| error.to_string())?;
    if snapshot.preset.as_ref() != Some(&before) {
        snapshot.preset = Some(before);
        snapshot.publish(subscriber);
        return Err("The pedal changed. Review the current preset and try again.".into());
    }
    let result = match action {
        Action::Refresh => unreachable!("handled above"),
        // Loading the current slot again reverts live edits, so only do it when asked.
        Action::Load { slot, discard } if before.slot == Some(slot) && !(discard && before.modified) => {
            return Ok(())
        }
        Action::Load { discard: false, .. } if before.modified => {
            return Err("Confirm discarding the live edits before loading another preset.".into());
        }
        Action::Load { slot, .. } => {
            let loaded = pedal.load(slot).map_err(|error| error.to_string())?;
            let confirmed = loaded.slot == Some(slot);
            snapshot.preset = Some(loaded);
            snapshot.publish(subscriber);
            return if confirmed {
                Ok(())
            } else {
                Err("The pedal reported a different preset after loading.".into())
            };
        }
        Action::Store { index, name } => {
            let current = before.slot.ok_or("The pedal did not report the current preset slot.")?;
            let name = name.unwrap_or_else(|| before.name.clone());
            if !before.modified && current == (Slot { bank: 1, index }) && name == before.name {
                return Ok(());
            }
            let user_bank = pedal.bank(1).map_err(|error| error.to_string())?;
            let bank_index = snapshot
                .banks
                .iter()
                .position(|bank| bank.bank == 1)
                .ok_or("The user preset bank is unavailable.")?;
            let target = usize::from(index);
            if user_bank.names.get(target) != snapshot.banks[bank_index].names.get(target) {
                snapshot.banks[bank_index] = user_bank;
                snapshot.publish(subscriber);
                return Err(
                    "The destination changed on the pedal. Review the user slot before saving."
                        .into(),
                );
            }
            if pedal.preset().map_err(|error| error.to_string())? != before {
                return Err("The pedal changed during the save check. Review the current preset and try again.".into());
            }
            match pedal.store(&name, index) {
                Ok((bank, stored)) => {
                    snapshot.banks[bank_index] = bank;
                    Ok(stored)
                }
                Err(error) => {
                    // Show what the pedal holds now, whatever part of the store happened.
                    if let Ok(bank) = pedal.bank(1) {
                        snapshot.banks[bank_index] = bank;
                    }
                    if let Ok(preset) = pedal.preset() {
                        snapshot.preset = Some(preset);
                    }
                    snapshot.publish(subscriber);
                    return Err(error.to_string());
                }
            }
        }
        Action::Edit {
            id,
            position,
            value,
        } => {
            if before.slot.is_none() {
                return Err("The pedal did not report the current preset slot. Try again.".into());
            }
            if !catalog::limit(id, position).is_some_and(|limit| limit.allows(value)) {
                return Err("The RP150 does not accept that value for this parameter.".into());
            }
            let parameter = before
                .parameters
                .iter()
                .find(|param| param.id == id && param.position == position)
                .ok_or("This parameter is unavailable in the current preset.")?;
            if parameter.value == value {
                return Ok(());
            }
            pedal.set_parameter(id, position, value)
        }
    };
    let after = result.map_err(|error| error.to_string())?;
    snapshot.preset = Some(after);
    snapshot.publish(subscriber);
    Ok(())
}

fn run_device(receiver: Receiver<Request>) {
    let mut subscriber = None;
    let mut snapshot = Snapshot {
        revision: 0,
        status: "connecting",
        detail: "Looking for the RP150…".into(),
        banks: Vec::new(),
        preset: None,
    };
    let mut pedal: Option<Pedal> = None;
    let mut next_connect = Instant::now();
    let mut next_check = Instant::now();
    loop {
        match receiver.recv_timeout(Duration::from_millis(45)) {
            Ok(Request::Subscribe(channel)) => {
                let _ = channel.send(EditorUpdate::Snapshot(snapshot.clone()));
                subscriber = Some(channel);
            }
            Ok(Request::CloseRequested) => {
                if let Some(channel) = &subscriber {
                    let _ = channel.send(EditorUpdate::CloseRequested);
                }
            }
            Ok(Request::Inspect(reply)) => {
                let result = match pedal.as_mut() {
                    Some(connected) => connected
                        .preset()
                        .map(|preset| {
                            if snapshot.preset.as_ref() != Some(&preset) {
                                snapshot.preset = Some(preset);
                                snapshot.publish(&subscriber);
                            }
                        })
                        .map_err(|error| error.to_string()),
                    None => Ok(()),
                };
                let _ = reply.send(result.map(|()| snapshot.clone()));
            }
            Ok(Request::Act {
                revision,
                action,
                reply,
            }) => {
                let result = pedal
                    .as_mut()
                    .ok_or_else(|| "The RP150 is disconnected.".to_string())
                    .and_then(|pedal| {
                        apply_action(pedal, &mut snapshot, &subscriber, revision, action)
                    });
                next_check = if result.is_ok() {
                    Instant::now() + Duration::from_secs(2)
                } else {
                    Instant::now()
                };
                let _ = reply.send(result.map(|()| snapshot.clone()));
            }
            Ok(Request::Stop) | Err(RecvTimeoutError::Disconnected) => break,
            Err(RecvTimeoutError::Timeout) => {}
        }

        if pedal.is_none() && Instant::now() >= next_connect {
            let connected = (|| {
                let mut connected = Pedal::open()?;
                connected.enable_notifications()?;
                let banks = vec![connected.bank(1)?, connected.bank(0)?];
                let preset = connected.preset()?;
                Ok::<_, std::io::Error>((connected, banks, preset))
            })();
            match connected {
                Ok((connected, banks, preset)) => {
                    snapshot.status = "connected";
                    snapshot.detail = "RP150 on USB".into();
                    snapshot.banks = banks;
                    snapshot.preset = Some(preset);
                    snapshot.publish(&subscriber);
                    pedal = Some(connected);
                    next_check = Instant::now() + Duration::from_secs(2);
                }
                Err(error) => {
                    let detail = match error.raw_os_error() {
                        Some(libc::EBUSY) => {
                            "The MIDI port is busy. Close gdigi or the other editor.".into()
                        }
                        Some(libc::EACCES) => "Linux denied access to the RP150 MIDI port.".into(),
                        _ => error.to_string(),
                    };
                    if snapshot.status != "disconnected" || snapshot.detail != detail {
                        snapshot.status = "disconnected";
                        snapshot.detail = detail;
                        snapshot.publish(&subscriber);
                    }
                    next_connect = Instant::now() + Duration::from_secs(1);
                }
            }
        }

        if let Some(connected) = pedal.as_mut() {
            let update = connected
                .update_pending(Duration::ZERO)
                .and_then(|pending| {
                    if pending || Instant::now() >= next_check {
                        next_check = Instant::now() + Duration::from_secs(2);
                        connected.preset().map(Some)
                    } else {
                        Ok(None)
                    }
                });
            match update {
                Ok(Some(preset)) if snapshot.preset.as_ref() != Some(&preset) => {
                    snapshot.preset = Some(preset);
                    snapshot.publish(&subscriber);
                }
                Err(error) => {
                    pedal = None;
                    snapshot.status = "disconnected";
                    snapshot.detail = error.to_string();
                    snapshot.banks.clear();
                    snapshot.preset = snapshot.preset.take().filter(|preset| preset.modified);
                    snapshot.publish(&subscriber);
                    next_connect = Instant::now() + Duration::from_secs(1);
                }
                _ => {}
            }
        }
    }
}

#[tauri::command]
fn subscribe(worker: State<DeviceWorker>, channel: Channel<EditorUpdate>) -> ActionResult {
    worker
        .sender
        .send(Request::Subscribe(channel))
        .map_err(|error| error.to_string())?;
    worker.subscribed.store(true, Ordering::Relaxed);
    Ok(())
}

async fn dispatch(
    sender: Sender<Request>,
    revision: u64,
    action: Action,
) -> Result<Snapshot, String> {
    let (reply, result) = mpsc::sync_channel(1);
    sender
        .send(Request::Act {
            revision,
            action,
            reply,
        })
        .map_err(|error| error.to_string())?;
    receive_snapshot(result).await
}

async fn receive_snapshot(result: Receiver<Result<Snapshot, String>>) -> Result<Snapshot, String> {
    tauri::async_runtime::spawn_blocking(move || {
        result.recv().map_err(|error| error.to_string())?
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn load_preset(
    worker: State<'_, DeviceWorker>,
    revision: u64,
    bank: u8,
    index: u8,
    discard: bool,
) -> Result<Snapshot, String> {
    let slot = Slot::new(bank, index).ok_or("Unknown preset slot.")?;
    dispatch(
        worker.sender.clone(),
        revision,
        Action::Load { slot, discard },
    )
    .await
}

#[tauri::command]
async fn edit_parameter(
    worker: State<'_, DeviceWorker>,
    revision: u64,
    id: u16,
    position: u8,
    value: u32,
) -> Result<Snapshot, String> {
    dispatch(
        worker.sender.clone(),
        revision,
        Action::Edit {
            id,
            position,
            value,
        },
    )
    .await
}

#[tauri::command]
async fn inspect_close(worker: State<'_, DeviceWorker>) -> Result<Snapshot, String> {
    let (reply, result) = mpsc::sync_channel(1);
    worker
        .sender
        .send(Request::Inspect(reply))
        .map_err(|error| error.to_string())?;
    receive_snapshot(result).await
}

#[tauri::command]
async fn save_preset(
    worker: State<'_, DeviceWorker>,
    revision: u64,
    index: u8,
    name: Option<String>,
) -> Result<Snapshot, String> {
    if index >= 50 {
        return Err("Choose a user preset slot.".into());
    }
    if let Some(name) = &name {
        if name.trim().is_empty()
            || name.len() > rp150_editor::NAME_LENGTH
            || name.bytes().any(|byte| !(0x20..=0x7e).contains(&byte))
        {
            return Err(format!(
                "Use 1 to {} plain letters, digits or symbols for the name.",
                rp150_editor::NAME_LENGTH
            ));
        }
    }
    dispatch(worker.sender.clone(), revision, Action::Store { index, name }).await
}

#[tauri::command]
async fn refresh(worker: State<'_, DeviceWorker>) -> Result<Snapshot, String> {
    dispatch(worker.sender.clone(), 0, Action::Refresh).await
}

#[tauri::command]
fn app_version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}

#[tauri::command]
fn finish_close(window: tauri::WebviewWindow) -> ActionResult {
    window.destroy().map_err(|error| error.to_string())
}

fn main() {
    let app = tauri::Builder::default()
        .manage(DeviceWorker::start())
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                let worker = window.state::<DeviceWorker>();
                if worker.subscribed.load(Ordering::Relaxed)
                    && worker.sender.send(Request::CloseRequested).is_ok()
                {
                    api.prevent_close();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            subscribe,
            load_preset,
            edit_parameter,
            inspect_close,
            save_preset,
            refresh,
            app_version,
            finish_close
        ])
        .build(tauri::generate_context!())
        .expect("Could not start the RP150 Editor");
    app.run(|app, event| {
        if matches!(event, tauri::RunEvent::Exit) {
            app.state::<DeviceWorker>().stop();
        }
    });
}
