package com.google.android.gms.tasks
fun interface OnSuccessListener<T> { fun onSuccess(r: T) }
abstract class Task<T> { abstract fun addOnSuccessListener(l: OnSuccessListener<in T>): Task<T> }
