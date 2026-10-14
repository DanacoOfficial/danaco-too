# Reguły R8 dla wydania (assembleRelease). Biblioteki (OkHttp, AndroidX, Compose) dostarczają własne reguły konsumenckie.

# kotlinx.serialization: serializatory generowane przez wtyczkę i obiekty towarzyszące (kontrakt, koperta WS).
-keepattributes *Annotation*, InnerClasses, Signature, RuntimeVisibleAnnotations
-dontnote kotlinx.serialization.AnnotationsKt
-keepclassmembers class kotlinx.serialization.json.** { *** Companion; }
-keepclasseswithmembers class kotlinx.serialization.json.** { kotlinx.serialization.KSerializer serializer(...); }
-keep,includedescriptorclasses class pl.danaco.too.**$$serializer { *; }
-keepclassmembers class pl.danaco.too.** { *** Companion; }
-keepclasseswithmembers class pl.danaco.too.** { kotlinx.serialization.KSerializer serializer(...); }

# Ślady stosu w zgłoszeniach błędów: numery wierszy zostają.
-keepattributes SourceFile, LineNumberTable
