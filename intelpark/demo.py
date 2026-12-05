from threading import Lock


class DemoClient:
    def __init__(self):
        self.lock = Lock()
        self.next_pass = 2
        self.passes = {1: {"id": 1, "objectName": "Courtyard", "amount": 1, "code": "4216"}}
        self.notifications = {
            "1": {"notificationId": "1", "title": "Welcome to demo mode", "objectName": "Courtyard",
                  "notification": "Gate actions and guest passes here use simulated data.", "viewed": False},
        }

    def check_auth(self):
        return True

    def list_gates(self):
        return [
            {"id": "1", "name": "Main entrance", "property_id": "1", "property_name": "Courtyard",
             "phone": "+1 (202) 555-0101", "snapshot_image": "/demo/snapshot.jpg"},
            {"id": "2", "name": "Service gate", "property_id": "1", "property_name": "Courtyard",
             "phone": "+1 (202) 555-0102", "snapshot_image": "/demo/snapshot.jpg"},
        ]

    def open_gate(self, gate_id):
        return gate_id in (1, 2)

    def list_properties(self):
        return [{"id": 1, "name": "Courtyard", "passesCount": 5, "carNumberPassAllowed": 1}]

    def list_passes(self):
        with self.lock:
            return list(self.passes.values())

    def create_pass(self, details):
        with self.lock:
            if details["objectId"] != 1:
                return {"result": False}
            pass_id = self.next_pass
            self.next_pass += 1
            self.passes[pass_id] = {**details, "id": pass_id, "objectName": "Courtyard", "code": str(4215 + pass_id)}
        return {"result": True, "successInfo": "Demo guest pass created"}

    def delete_pass(self, pass_id):
        with self.lock:
            return {"result": self.passes.pop(pass_id, None) is not None}

    def list_notifications(self):
        with self.lock:
            return list(self.notifications.values())

    def mark_notification_read(self, notification_id):
        with self.lock:
            entry = self.notifications.get(notification_id)
            if entry is not None:
                self.notifications[notification_id] = {**entry, "viewed": True}
            return {"result": entry is not None}

    def delete_notification(self, notification_id):
        with self.lock:
            return {"result": self.notifications.pop(notification_id, None) is not None}

    def register_push_token(self, _token):
        return {"result": True}

    def list_cameras(self):
        return [{"camId": "demo", "camName": "Main entrance", "objectName": "Courtyard",
                 "snapshot": "/demo/snapshot.jpg", "stream": "/demo/index.m3u8"}]
