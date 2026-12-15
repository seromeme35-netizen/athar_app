"""Adds what the app needs to the generated AndroidManifest.xml (idempotent)."""
import re, sys
p = sys.argv[1]
s = open(p, encoding="utf-8").read()

perms = [
    "android.permission.POST_NOTIFICATIONS",
    "android.permission.ACCESS_COARSE_LOCATION",
    "android.permission.ACCESS_FINE_LOCATION",
]
add = "".join(f'    <uses-permission android:name="{x}" />\n' for x in perms if x not in s)
if add:
    s = s.replace("</manifest>", add + "</manifest>")

meta = """        <meta-data android:name="com.google.firebase.messaging.default_notification_icon" android:resource="@drawable/ic_stat_athar" />
        <meta-data android:name="com.google.firebase.messaging.default_notification_channel_id" android:value="urgent" />
        <meta-data android:name="com.google.firebase.messaging.default_notification_color" android:resource="@color/athar_teal" />
"""
if "default_notification_channel_id" not in s:
    s = s.replace("</application>", meta + "    </application>")

open(p, "w", encoding="utf-8").write(s)
print("manifest patched")
