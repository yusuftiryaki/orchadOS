// orchados-camera: the one program of the kit that links Insta360's Camera SDK.
//
// The recorder (Python) starts it and speaks JSON lines: one request object
// per line on stdin, one reply per request on stdout, plus unsolicited
// {"event": ...} lines from the SDK's notifications. A crash in the
// closed-source SDK takes down only this process. Contract: docs/arayuzler.md
// "Kit kamerası"; build: build.sh (the SDK is never in this repo).
//
//   cmd         request fields           reply data
//   connect                              {model, serial, firmware}
//   status                               {recording, battery_pct, on_adapter, storage, free_bytes}
//   prepare     resolution (7680_3840_30) {resolution}
//   sync_time   utc_s, tz_offset_s       {}
//   start                                {}
//   stop                                 {files: [...]}   (every part)
//   media_time                           {media_ms}
//   list                                 {files: [...]}
//   delete      files: [...]             {deleted: [...], failed: [...]}
//
// Events: capture_stopped, temperature_high, storage_full, battery_low,
// disconnected. Exits 0 on stdin EOF, after closing the camera. Never stops a
// recording on its own: the video is on the camera's card, so a USB drop only
// ends the control link (EnableAutoStopRecordAfterDisconnet(false)).
//
// Call sequence verified against an X4 Air on 2026-12-21 (SDK 2.1.8). Without
// SetActiveSensor(ALL) the camera records a single lens.

#include <camera/camera.h>
#include <camera/device_discovery.h>

#include <cctype>
#include <chrono>
#include <cstdint>
#include <iostream>
#include <map>
#include <memory>
#include <mutex>
#include <sstream>
#include <stdexcept>
#include <string>
#include <thread>
#include <vector>

namespace {

std::mutex out_mutex;

void emit(const std::string& line) {
    std::lock_guard<std::mutex> lock(out_mutex);
    std::cout << line << "\n" << std::flush;
}

std::string quote(const std::string& text) {
    std::string out = "\"";
    for (char c : text) {
        if (c == '"' || c == '\\') {
            out += '\\';
            out += c;
        } else if (static_cast<unsigned char>(c) < 0x20) {
            out += ' ';
        } else {
            out += c;
        }
    }
    return out + "\"";
}

std::string quote_list(const std::vector<std::string>& items) {
    std::string out = "[";
    for (const auto& item : items) {
        if (out.size() > 1) out += ", ";
        out += quote(item);
    }
    return out + "]";
}

// A request: a flat JSON object whose values are strings, numbers or arrays
// of strings (delete's "files").
struct Request {
    std::map<std::string, std::string> scalars;
    std::map<std::string, std::vector<std::string>> lists;

    std::string text(const std::string& key, const std::string& fallback = "") const {
        auto it = scalars.find(key);
        return it == scalars.end() ? fallback : it->second;
    }
    long long number(const std::string& key, long long fallback) const {
        auto it = scalars.find(key);
        if (it == scalars.end() || it->second.empty()) return fallback;
        return std::stoll(it->second);
    }
};

Request parse_request(const std::string& line) {
    Request req;
    size_t i = 0;
    auto skip = [&]() {
        while (i < line.size() && std::isspace(static_cast<unsigned char>(line[i]))) ++i;
    };
    auto read_string = [&]() {
        std::string s;
        ++i;  // opening quote
        while (i < line.size() && line[i] != '"') {
            if (line[i] == '\\' && i + 1 < line.size()) ++i;
            s += line[i++];
        }
        ++i;  // closing quote
        return s;
    };
    skip();
    if (i >= line.size() || line[i] != '{') throw std::runtime_error("request is not a JSON object");
    ++i;
    while (i < line.size()) {
        skip();
        if (i >= line.size() || line[i] == '}') break;
        if (line[i] != '"') throw std::runtime_error("bad request: key expected");
        const std::string key = read_string();
        skip();
        if (i >= line.size() || line[i] != ':') throw std::runtime_error("bad request: ':' expected");
        ++i;
        skip();
        if (i < line.size() && line[i] == '"') {
            req.scalars[key] = read_string();
        } else if (i < line.size() && line[i] == '[') {
            ++i;
            auto& items = req.lists[key];
            while (true) {
                skip();
                if (i >= line.size()) throw std::runtime_error("bad request: unterminated array");
                if (line[i] == ']') { ++i; break; }
                if (line[i] == ',') { ++i; continue; }
                if (line[i] != '"') throw std::runtime_error("bad request: only string arrays");
                items.push_back(read_string());
            }
        } else {
            std::string value;
            while (i < line.size() && line[i] != ',' && line[i] != '}') value += line[i++];
            while (!value.empty() && std::isspace(static_cast<unsigned char>(value.back()))) value.pop_back();
            req.scalars[key] = value;
        }
        skip();
        if (i < line.size() && line[i] == ',') ++i;
    }
    return req;
}

const char* storage_name(ins_camera::CardState state) {
    switch (state) {
    case ins_camera::STOR_CS_PASS: return "ok";
    case ins_camera::STOR_CS_NOCARD: return "no_card";
    case ins_camera::STOR_CS_NOSPACE: return "full";
    case ins_camera::STOR_CS_INVALID_FORMAT: return "bad_format";
    case ins_camera::STOR_CS_WPCARD: return "write_protected";
    default: return "error";
    }
}

class Helper {
public:
    ~Helper() { close(); }

    std::string handle(const std::string& cmd, const Request& req) {
        if (cmd == "connect") return connect();
        if (!camera_) throw std::runtime_error("not connected");
        if (!camera_->IsConnected()) {
            if (!lost_reported_) {
                lost_reported_ = true;
                emit("{\"event\": \"disconnected\"}");
            }
            throw std::runtime_error("camera disconnected");
        }
        if (cmd == "status") return status();
        if (cmd == "prepare") return prepare(req);
        if (cmd == "sync_time") return sync_time(req);
        if (cmd == "start") return start();
        if (cmd == "stop") return stop();
        if (cmd == "media_time") {
            return "{\"media_ms\": " + std::to_string(camera_->GetCameraMediaTime()) + "}";
        }
        if (cmd == "list") return "{\"files\": " + quote_list(camera_->GetCameraFilesList()) + "}";
        if (cmd == "delete") return remove(req);
        throw std::runtime_error("unknown command " + cmd);
    }

    void close() {
        if (camera_) {
            camera_->Close();
            camera_.reset();
        }
    }

private:
    std::string connect() {
        if (camera_ && camera_->IsConnected()) return info_;
        camera_.reset();
        ins_camera::SetLogLevel(ins_camera::LogLevel::ERR);
        ins_camera::DeviceDiscovery discovery;
        auto list = discovery.GetAvailableDevices();
        if (list.empty()) throw std::runtime_error("no camera");
        const std::string serial = list[0].serial_number;
        const std::string name = list[0].camera_name;
        const std::string firmware = list[0].fw_version;
        auto camera = std::make_shared<ins_camera::Camera>(list[0].info);
        const bool opened = camera->Open();
        discovery.FreeDeviceDescriptors(list);
        if (!opened) throw std::runtime_error("failed to open the camera");
        // A USB drop must not stop a scan's recording (it is on the camera's card).
        camera->EnableAutoStopRecordAfterDisconnet(false);
        camera->SetBatteryLowNotification([](int) { emit("{\"event\": \"battery_low\"}"); });
        camera->SetStorageFullNotification([]() { emit("{\"event\": \"storage_full\"}"); });
        camera->SetCaptureStoppedNotification(
            [](const std::string&, int) { emit("{\"event\": \"capture_stopped\"}"); });
        camera->SetTemperatureHighNotification([]() { emit("{\"event\": \"temperature_high\"}"); });
        camera_ = camera;
        lost_reported_ = false;
        info_ = "{\"model\": " + quote(name) + ", \"serial\": " + quote(serial) +
                ", \"firmware\": " + quote(firmware) + "}";
        return info_;
    }

    std::string status() {
        ins_camera::BatteryStatus battery{};
        const bool have_battery = camera_->GetBatteryStatus(battery);
        ins_camera::StorageStatus storage{};
        const bool have_storage = camera_->GetStorageState(storage);
        std::ostringstream out;
        out << "{\"recording\": " << (camera_->CaptureCurrentStatus() ? "true" : "false")
            << ", \"battery_pct\": " << (have_battery ? std::to_string(battery.battery_level) : "null")
            << ", \"on_adapter\": "
            << (have_battery ? (battery.power_type == ins_camera::ADAPTER ? "true" : "false") : "null")
            << ", \"storage\": " << (have_storage ? quote(storage_name(storage.state)) : "null")
            << ", \"free_bytes\": " << (have_storage ? std::to_string(storage.free_space) : "null")
            << "}";
        return out.str();
    }

    // Both lenses, normal video, the named resolution. After the sensor switch
    // the camera's resolution list needs a moment to reflect both lenses, so
    // poll for the name (bounded, well inside the recorder's 15 s budget)
    // instead of sleeping blindly.
    std::string prepare(const Request& req) {
        const std::string name = req.text("resolution", "7680_3840_30");
        const auto mode = ins_camera::CameraFunctionMode::FUNCTION_MODE_NORMAL_VIDEO;
        if (!camera_->SetActiveSensor(ins_camera::SENSOR_DEVICE_ALL))
            throw std::runtime_error("SetActiveSensor failed");
        const auto deadline = std::chrono::steady_clock::now() + std::chrono::seconds(8);
        bool found = false;
        ins_camera::VideoResolution pick{};
        while (true) {
            if (!camera_->SetVideoSubMode(ins_camera::SubVideoMode::VIDEO_NORMAL))
                throw std::runtime_error("SetVideoSubMode failed");
            for (auto res : camera_->GetSupportedVideoResolutions(mode)) {
                if (camera_->GetVideoResolutionName(res) == name) {
                    pick = res;
                    found = true;
                    break;
                }
            }
            if (found || std::chrono::steady_clock::now() >= deadline) break;
            std::this_thread::sleep_for(std::chrono::milliseconds(250));
        }
        if (!found) throw std::runtime_error("resolution " + name + " not supported (GetSupportedVideoResolutions)");
        ins_camera::RecordParams params;
        params.resolution = pick;
        if (!camera_->SetVideoCaptureParams(params, mode))
            throw std::runtime_error("SetVideoCaptureParams failed");
        return "{\"resolution\": " + quote(name) + "}";
    }

    std::string sync_time(const Request& req) {
        if (!req.scalars.count("utc_s")) throw std::runtime_error("utc_s missing");
        const uint64_t utc_s = static_cast<uint64_t>(req.number("utc_s", 0));
        const int32_t offset = static_cast<int32_t>(req.number("tz_offset_s", 0));
        if (!camera_->SyncLocalTimeToCamera(utc_s, offset))
            throw std::runtime_error("SyncLocalTimeToCamera failed");
        return "{}";
    }

    std::string start() {
        if (!camera_->StartRecording()) throw std::runtime_error("StartRecording failed");
        return "{}";
    }

    std::string stop() {
        const auto url = camera_->StopRecording();
        if (url.Empty()) throw std::runtime_error("StopRecording returned no file");
        return "{\"files\": " + quote_list(url.OriginUrls()) + "}";
    }

    std::string remove(const Request& req) {
        std::vector<std::string> deleted, failed;
        auto it = req.lists.find("files");
        if (it != req.lists.end()) {
            for (const auto& file : it->second)
                (camera_->DeleteCameraFile(file) ? deleted : failed).push_back(file);
        }
        return "{\"deleted\": " + quote_list(deleted) + ", \"failed\": " + quote_list(failed) + "}";
    }

    std::shared_ptr<ins_camera::Camera> camera_;
    std::string info_;
    bool lost_reported_ = false;
};

}  // namespace

int main() {
    Helper helper;
    std::string line;
    while (std::getline(std::cin, line)) {
        if (line.find_first_not_of(" \t\r") == std::string::npos) continue;
        std::string id = "null";
        try {
            const Request req = parse_request(line);
            id = req.text("id", "null");
            const std::string data = helper.handle(req.text("cmd"), req);
            emit("{\"id\": " + id + ", \"ok\": true, \"data\": " + data + "}");
        } catch (const std::exception& error) {
            emit("{\"id\": " + id + ", \"ok\": false, \"error\": " + quote(error.what()) + "}");
        }
    }
    helper.close();
    return 0;
}
