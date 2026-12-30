# Capacitor finds plugins, their methods and their annotations by reflection. Its own rules
# are not enough: the shrunk app crashed when a plugin read its permissions. Keep all of it.
-keep class com.getcapacitor.** { *; }
-keep class app.nightarc.field.** { *; }

# Keep line numbers, so that a crash report from a phone can be read.
-keepattributes SourceFile,LineNumberTable
