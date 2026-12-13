"""New rows in the history's shape: the same columns, and numbers kept as numbers. A day's rows can have a numeric
column that's all empty (no going yet, no official ratings in a bumper), which pandas would otherwise read as text
and carry into the whole history when the two are joined."""
import pandas as pd


def shaped(df, template):
    df = df.reindex(columns=template.columns)
    for c, t in template.dtypes.items():
        if pd.api.types.is_bool_dtype(t):
            if df[c].notna().all():
                df[c] = df[c].astype(bool)
        elif pd.api.types.is_numeric_dtype(t):
            df[c] = pd.to_numeric(df[c], errors="coerce")
    return df
